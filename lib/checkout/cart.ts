import { isStockExpired } from "@/lib/products/expiry";
import { dealerLicenceExpired } from "@/lib/store-policies/dealer-licence";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { applyDiscountToLineItems, type PricingResult, type ValidatedDiscount } from "@/lib/discounts";
import { toCents, volumeUnitPriceOrNull } from "@/lib/pricing/volume-pricing";
import { safeImageUrl } from "@/lib/storefront/home-content";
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
  /** F-1008: most units one order may contain; null = no cap. */
  maxQtyPerOrder?: number | null;
  /** F-1015: minimum order quantity and pack multiple; null = none. */
  minQtyPerOrder?: number | null;
  qtyStep?: number | null;
  /** false once the product is archived or deactivated (SRS 4.3.3 stale cart item). */
  sellable: boolean;
  requiresApplicatorCredential: boolean;
  /** F-1012: hazardous goods; the checkout tells the buyer they ship only by permitted carriers. */
  dangerousGoods?: boolean;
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
  // F-1379: an expired dealer licence stops restricted-use sales.
  const licenceExpired = dealerLicenceExpired((await prisma.tenant.findUnique({ where: { id: tenantId }, select: { dealerLicenceExpiry: true } }))?.dealerLicenceExpiry);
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
                regulatoryClass: true,
                approvedLabelUrl: true,
                stockExpiryDate: true,
                maxQtyPerOrder: true,
                minQtyPerOrder: true,
                qtyStep: true,
                requiresApplicatorCredential: true,
                dangerousGoods: true,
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
    maxQtyPerOrder: it.product.maxQtyPerOrder,
    minQtyPerOrder: it.product.minQtyPerOrder,
    qtyStep: it.product.qtyStep,
    // SRS 3.3.2: a restricted_use product is only sellable with a valid approved label on file (the same rule add-to-cart
    // enforces). A line added while the label was valid must stop being purchasable the moment it is removed or malformed.
    sellable:
      it.product.isActive &&
      it.product.archivedAt === null &&
      !isStockExpired(it.product.stockExpiryDate) && // F-1000: expired stock is never sold
      !(licenceExpired && it.product.regulatoryClass === "restricted_use") && // F-1379
      (it.product.regulatoryClass !== "restricted_use" || safeImageUrl(it.product.approvedLabelUrl) !== null),
    requiresApplicatorCredential: it.product.requiresApplicatorCredential,
    dangerousGoods: it.product.dangerousGoods,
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
    } else if (line.minQtyPerOrder != null && line.quantity < line.minQtyPerOrder) {
      conflicts.push({ productId: line.productId, available: line.minQtyPerOrder, requested: line.quantity, reason: "min" }); // F-1015
    } else if (line.qtyStep != null && line.qtyStep > 1 && line.quantity % line.qtyStep !== 0) {
      conflicts.push({ productId: line.productId, available: line.qtyStep, requested: line.quantity, reason: "step", step: line.qtyStep }); // F-1015
    } else if (line.maxQtyPerOrder != null && line.quantity > line.maxQtyPerOrder) {
      conflicts.push({ productId: line.productId, available: line.maxQtyPerOrder, requested: line.quantity, reason: "limit" }); // F-1008
    } else if (line.stock < line.quantity) {
      conflicts.push({ productId: line.productId, available: Math.max(0, line.stock), requested: line.quantity });
    }
  }
  return conflicts;
}

/**
 * A-005: the per-line check above judges every cart line and every bundle ON ITS OWN, so a loose line and a bundle that both need the
 * same product (or two bundles sharing a constituent) each pass while together they exceed the stock - the customer then pays for an
 * order that lands in payment_confirmed_oversold. This sums the demand per product across lines AND bundle constituents and reports
 * what no single check can see. A conflict a loose line can fix is reported against that line ("only N left" = what the bundles
 * leave over); when the bundles alone exceed the stock, every bundle needing that product is flagged instead.
 */
export function findCombinedStockConflicts(
  lines: Pick<CheckoutLine, "productId" | "name" | "quantity" | "stock">[],
  bundles: { bundleId: string; name: string; quantity: number; constituents: { productId: string; name: string; quantity: number; stock: number }[] }[]
): { items: StockConflictItem[]; bundleItems: { bundleId: string; name: string; requested: number; available: number; blocking: string[] }[] } {
  const stockOf = new Map<string, number>();
  const nameOf = new Map<string, string>();
  const lineQty = new Map<string, number>();
  for (const l of lines) {
    stockOf.set(l.productId, l.stock);
    nameOf.set(l.productId, l.name);
    lineQty.set(l.productId, l.quantity);
  }
  const bundleDemand = new Map<string, number>();
  for (const b of bundles) {
    for (const c of b.constituents) {
      bundleDemand.set(c.productId, (bundleDemand.get(c.productId) ?? 0) + c.quantity * b.quantity);
      if (!stockOf.has(c.productId)) stockOf.set(c.productId, c.stock);
      if (!nameOf.has(c.productId)) nameOf.set(c.productId, c.name);
    }
  }
  const items: StockConflictItem[] = [];
  const overByBundles = new Set<string>();
  for (const [productId, demandByBundles] of bundleDemand) {
    const stock = Math.max(0, stockOf.get(productId) ?? 0);
    const loose = lineQty.get(productId) ?? 0;
    if (loose + demandByBundles <= stock) continue;
    if (loose > 0 && demandByBundles <= stock) items.push({ productId, available: stock - demandByBundles, requested: loose });
    else overByBundles.add(productId);
  }
  const bundleItems: { bundleId: string; name: string; requested: number; available: number; blocking: string[] }[] = [];
  for (const b of bundles) {
    const blocking = b.constituents.filter((c) => overByBundles.has(c.productId));
    if (blocking.length === 0) continue;
    const units = Math.min(...b.constituents.map((c) => (c.quantity > 0 ? Math.floor(Math.max(0, stockOf.get(c.productId) ?? c.stock) / c.quantity) : 0)));
    bundleItems.push({ bundleId: b.bundleId, name: b.name, requested: b.quantity, available: Number.isFinite(units) ? units : 0, blocking: blocking.map((c) => nameOf.get(c.productId) ?? c.name) });
  }
  return { items, bundleItems };
}

/** Product ids of every line that requires an applicator license (SRS 3.3.2 / 4.3.4). */
export function applicatorRequiredProductIds(lines: CheckoutLine[]): string[] {
  return lines.filter((l) => l.requiresApplicatorCredential).map((l) => l.productId);
}

/**
 * F-2137: product ids that need an applicator license, INCLUDING restricted products that sit inside a bundle in the cart.
 * A bundle with a restricted constituent is licence-gated exactly like the loose product.
 */
export function applicatorRequiredProductIdsWithBundles(
  lines: CheckoutLine[],
  bundleLines: { constituents: { productId: string; requiresApplicatorCredential: boolean }[] }[]
): string[] {
  const ids = new Set(applicatorRequiredProductIds(lines));
  for (const b of bundleLines) for (const c of b.constituents) if (c.requiresApplicatorCredential) ids.add(c.productId);
  return [...ids];
}

/** Module 6.6's single pricing function applied to the checkout lines (list price, no volume breaks yet). */
export function priceCheckoutLines(
  discount: Pick<ValidatedDiscount, "type" | "value" | "scope" | "scopeIds"> | null,
  lines: (Pick<CheckoutLine, "productId" | "categoryId" | "price" | "quantity"> & { volumeUnitPrice?: number | null })[],
  /** Bundle lines are appended AFTER the item lines in the result; only a store-wide code discounts them. */
  bundles: CheckoutBundlePricingLine[] = []
): PricingResult {
  return applyDiscountToLineItems(discount, [
    ...lines.map((l) => ({ productId: l.productId, categoryId: l.categoryId, unitPrice: l.price, quantity: l.quantity, volumeUnitPrice: l.volumeUnitPrice ?? null })),
    ...bundles.map((b) => ({ productId: b.bundleId, categoryId: "", unitPrice: b.price, quantity: b.quantity, volumeUnitPrice: null, isBundle: true })),
  ]);
}

/** A bundle cart line as the discount math sees it (Module 12.3): charged at Bundle.price x quantity. */
export type CheckoutBundlePricingLine = { bundleId: string; price: number; quantity: number };

/** Bundle subtotal in major units, summed in integer cents. Counts toward a discount's minimum order value. */
export function bundleSubtotal(bundles: Pick<CheckoutBundlePricingLine, "price" | "quantity">[]): number {
  return bundles.reduce((s, b) => s + toCents(b.price) * b.quantity, 0) / 100;
}

/** Item subtotal + bundle subtotal, summed in integer cents (the figure minimumOrderValue is checked against). */
export function checkoutSubtotalWithBundles(itemSubtotal: number, bundles: Pick<CheckoutBundlePricingLine, "price" | "quantity">[]): number {
  return (toCents(itemSubtotal) + Math.round(bundleSubtotal(bundles) * 100)) / 100;
}
