import { withTenantContext } from "@/lib/auth-db";
import { applyDiscountToLineItems, type PricingResult, type ValidatedDiscount } from "@/lib/discounts";
import { toCents, volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import type { ShippingAddress, StockConflictItem } from "./shared";

// ============================================================================================
// Module 7.6 (SRS 4.3.4) — the checkout's SERVER-SIDE read of the customer's persisted Module 7.4
// cart (Cart/CartItem), with the extra per-product facts checkout needs that the cart page's
// CartLine shape does not carry (requiresApplicatorCredential, isActive/archivedAt, categoryId).
//
// FRESHNESS: every call is a brand-new query inside its own withTenantContext transaction, reading
// Product.stock AT THE MOMENT OF THE CALL — nothing is cached between calls, and nothing the client
// rendered (its last-seen stock, its quantities) is trusted. create-session calls this once per
// request, so the stock it re-validates against is the live value, not the cart page's.
// ============================================================================================

export type CheckoutLine = {
  cartItemId: string;
  productId: string;
  categoryId: string;
  name: string;
  /** List price (major units) — Product.price is Decimal(10,2), so Number() is exact here. */
  price: number;
  currency: string;
  quantity: number;
  stock: number;
  /** false once the product is archived or deactivated (SRS 4.3.3 stale cart item). */
  sellable: boolean;
  requiresApplicatorCredential: boolean;
  /** Module 12.4: volume-tier unit price for this quantity (Standard+ only), null when no tier applies. */
  volumeUnitPrice: number | null;
};

export type CheckoutCart = {
  cartId: string;
  lines: CheckoutLine[];
  /** Pre-discount subtotal at the VOLUME-RESOLVED unit prices (== list when no tier applies), summed in
   *  integer minor units. Module 12.4: discount minimumOrderValue is checked against this. */
  subtotal: number;
  /** Pure list-price subtotal (no volume tiers). */
  listSubtotal: number;
  currency: string;
  shippingAddress: Partial<ShippingAddress> | null;
};

/**
 * Reads the logged-in customer's cart. Returns null when the customer has no Cart row at all
 * (never creates one — checkout of a cart that doesn't exist is simply "cart_empty").
 */
export async function readCheckoutCart(tenantId: string, customerId: string): Promise<CheckoutCart | null> {
  const volumeEnabled = await withTenantContext(tenantId, async (tx) => {
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    return t?.plan === "standard" || t?.plan === "business";
  });
  const cart = await withTenantContext(tenantId, (tx) =>
    tx.cart.findUnique({
      where: { tenantId_customerId: { tenantId, customerId } },
      select: {
        id: true,
        shippingAddress: true,
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            quantity: true,
            product: {
              select: {
                id: true,
                categoryId: true,
                name: true,
                price: true,
                currency: true,
                stock: true,
                isActive: true,
                archivedAt: true,
                requiresApplicatorCredential: true,
                priceBreaks: true,
              },
            },
          },
        },
      },
    })
  );
  if (!cart) return null;

  const lines: CheckoutLine[] = cart.items.map((it) => ({
    cartItemId: it.id,
    productId: it.product.id,
    categoryId: it.product.categoryId,
    name: it.product.name,
    price: Number(it.product.price),
    currency: it.product.currency,
    quantity: it.quantity,
    stock: it.product.stock,
    sellable: it.product.isActive && it.product.archivedAt === null,
    requiresApplicatorCredential: it.product.requiresApplicatorCredential,
    volumeUnitPrice: volumeUnitPriceOrNull(Number(it.product.price), it.product.priceBreaks, it.quantity, volumeEnabled),
  }));
  const subtotalMinor = lines.reduce((s, l) => s + (l.volumeUnitPrice !== null ? toCents(l.volumeUnitPrice) : toCents(l.price)) * l.quantity, 0);
  const listMinor = lines.reduce((s, l) => s + toCents(l.price) * l.quantity, 0);
  return {
    cartId: cart.id,
    lines,
    subtotal: subtotalMinor / 100,
    listSubtotal: listMinor / 100,
    currency: lines[0]?.currency ?? "USD",
    shippingAddress: (cart.shippingAddress as Partial<ShippingAddress> | null) ?? null,
  };
}

/**
 * EVERY line whose current stock cannot cover its requested quantity — collected in ONE pass, never
 * stopping at the first. A product that is no longer sellable (archived/deactivated) is reported
 * with available 0 and reason "unavailable" (it would otherwise reach the order as a dead line).
 */
export function findStockConflicts(lines: CheckoutLine[]): StockConflictItem[] {
  const conflicts: StockConflictItem[] = [];
  for (const line of lines) {
    if (!line.sellable) {
      conflicts.push({ productId: line.productId, available: 0, requested: line.quantity, reason: "unavailable" });
    } else if (line.stock < line.quantity) {
      conflicts.push({ productId: line.productId, available: Math.max(0, line.stock), requested: line.quantity });
    }
  }
  return conflicts;
}

/** Product ids of every line that requires an applicator license (SRS 3.3.2 / 4.3.4). */
export function applicatorRequiredProductIds(lines: CheckoutLine[]): string[] {
  return lines.filter((l) => l.requiresApplicatorCredential).map((l) => l.productId);
}

/** Module 6.6's single pricing function applied to the checkout lines (list price, no volume breaks yet). */
export function priceCheckoutLines(
  discount: Pick<ValidatedDiscount, "type" | "value" | "scope" | "scopeIds"> | null,
  lines: (Pick<CheckoutLine, "productId" | "categoryId" | "price" | "quantity"> & { volumeUnitPrice?: number | null })[]
): PricingResult {
  return applyDiscountToLineItems(
    discount,
    lines.map((l) => ({ productId: l.productId, categoryId: l.categoryId, unitPrice: l.price, quantity: l.quantity, volumeUnitPrice: l.volumeUnitPrice ?? null }))
  );
}
