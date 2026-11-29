import { Prisma } from "@prisma/client";
import { withTenantContext, resolveUserTenantId } from "@/lib/auth-db";
import { resolveUnitPrice } from "@/lib/pricing/volume-pricing";
import { addToCart, MAX_LINE_QUANTITY, type AddToCartOutcome, type CartOwner } from "@/lib/cart/cart";
import { BUNDLE_MAX_CART_QUANTITY } from "@/lib/bundles/shared";

// Module 12.2 (SRS 3.14.6) - reorder = a thin loop over Module 7.4's addToCart. All availability /
// archived / active / stock / restricted-label re-validation happens INSIDE addToCart (no copy here);
// the cart always uses LIVE prices, and price changes are only REPORTED. Checkout-time gates
// (applicator credential, Module 7.6) are untouched: reorder never bypasses them.
//
// Bundles (Module 12.3): OrderItem.bundleId groups the N rows of one bundle purchase. The grouping is
// FEATURE-DETECTED from the generated Prisma schema (OrderItemScalarFieldEnum). A group is ONE unit:
// re-added through the bundle-aware `bundleCart.addBundleToCart` seam as ONE cart entry, or skipped as
// ONE unit (bundle retired, or no bundle-aware cart exists yet). It is never iterated as N products.
// FORWARD-PROVISIONED: no bundle cart entry exists in this build, so the default seam is absent and
// bundle groups are skipped as a unit with reason "bundle_unavailable" until 12.3 supplies it.

export const REORDER_MAX_UNITS = 100;

export type SkipReason =
  | "not_available"
  | "out_of_stock"
  | "max_quantity_reached"
  | "invalid_quantity"
  | "cart_full"
  | "bundle_retired"
  | "bundle_unavailable"
  | "too_many_items";

export interface ReorderSkip {
  name: string;
  reason: SkipReason;
  message: string;
  bundle?: boolean;
}
export interface ReorderResult {
  addedCount: number;
  skippedCount: number;
  skipped: ReorderSkip[];
  priceChanges: { name: string; was: number; now: number }[];
  /** Names whose quantity was lowered to the available stock. */
  adjusted: string[];
}

export interface BundleCartAdapter {
  addBundleToCart: (
    tenantId: string,
    owner: CartOwner,
    bundleId: string,
    quantity: number
  ) => Promise<{ ok: true } | { ok: false; reason?: string; message?: string }>;
}

export interface ReorderDeps {
  addToCart: typeof addToCart;
  bundleCart?: BundleCartAdapter;
  /** Override feature detection (tests). */
  bundleGroupingSupported?: boolean;
}

export const BUNDLE_GROUPING_SUPPORTED = "bundleId" in Prisma.OrderItemScalarFieldEnum;

export class ReorderError extends Error {
  constructor(
    readonly code: "not_found",
    message: string
  ) {
    super(message);
  }
}

type LoadedItem = { productId: string; name: string; price: Prisma.Decimal; quantity: number; bundleId?: string | null; bundleQuantity?: number | null };

/** Bundles bought in the original purchase (snapshot on every constituent row); 1 when absent, clamped to the cart ceiling. */
export function reorderBundleQuantity(snapshot: number | null | undefined): number {
  return Number.isInteger(snapshot) && (snapshot as number) >= 1 ? Math.min(snapshot as number, BUNDLE_MAX_CART_QUANTITY) : 1;
}
type Unit =
  | { kind: "bundle"; bundleId: string; qty: number }
  | { kind: "item"; productId: string; name: string; qty: number; price: number };

export async function reorderFromOrder(
  orderId: string,
  customerId: string,
  opts: { tenantId?: string; deps?: Partial<ReorderDeps> } = {}
): Promise<ReorderResult> {
  const deps: ReorderDeps = { addToCart, ...opts.deps };
  const tenantId = opts.tenantId ?? (await resolveUserTenantId(customerId));
  if (!tenantId) throw new ReorderError("not_found", "Order not found.");
  const grouping = deps.bundleGroupingSupported ?? BUNDLE_GROUPING_SUPPORTED;

  const loaded = await withTenantContext(tenantId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId, customerId }, // ownership enforced in the query itself
      select: {
        id: true,
        items: {
          orderBy: { id: "asc" },
          select: { productId: true, name: true, price: true, quantity: true, ...(grouping ? { bundleId: true, bundleQuantity: true } : {}) },
        },
      },
    });
    if (!order) return null;
    const items = order.items as LoadedItem[];
    const bundleIds = [...new Set(items.map((i) => i.bundleId).filter((b): b is string => !!b))];
    const bundles = bundleIds.length
      ? await tx.bundle.findMany({ where: { id: { in: bundleIds }, tenantId }, select: { id: true, name: true, isActive: true } })
      : [];
    const products = await tx.product.findMany({
      where: { id: { in: [...new Set(items.map((i) => i.productId))] }, tenantId },
      select: { id: true, price: true, priceBreaks: true },
    });
    const tenantRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    // F-2130: what the cart already holds, so a second Reorder click tops lines up to the order quantity instead of doubling them.
    const inCart = await tx.cartItem.findMany({ where: { cart: { tenantId, customerId } }, select: { productId: true, quantity: true } });
    return {
      inCart: new Map(inCart.map((c) => [c.productId, c.quantity])),
      items,
      bundles: new Map(bundles.map((b) => [b.id, b])),
      products: new Map(products.map((p) => [p.id, { price: Number(p.price), priceBreaks: p.priceBreaks }])),
      volumeEnabled: tenantRow?.plan === "standard" || tenantRow?.plan === "business",
    };
  });
  if (!loaded) throw new ReorderError("not_found", "Order not found.");

  const owner: CartOwner = { customerId };
  const result: ReorderResult = { addedCount: 0, skippedCount: 0, skipped: [], priceChanges: [], adjusted: [] };

  // One unit per bundle group, one per distinct product (duplicate lines merged).
  const units: Unit[] = [];
  const bundleSeen = new Set<string>();
  const itemSeen = new Map<string, Extract<Unit, { kind: "item" }>>();
  for (const i of loaded.items) {
    if (grouping && i.bundleId) {
      if (!bundleSeen.has(i.bundleId)) {
        bundleSeen.add(i.bundleId);
        units.push({ kind: "bundle", bundleId: i.bundleId, qty: reorderBundleQuantity(i.bundleQuantity) });
      }
      continue; // constituent rows are NOT units; the bundle is
    }
    const u = itemSeen.get(i.productId);
    if (u) u.qty = Math.min(MAX_LINE_QUANTITY, u.qty + i.quantity);
    else {
      const nu = { kind: "item" as const, productId: i.productId, name: i.name, qty: Math.min(MAX_LINE_QUANTITY, i.quantity), price: Number(i.price) };
      itemSeen.set(i.productId, nu);
      units.push(nu);
    }
  }

  const skip = (s: ReorderSkip) => {
    result.skippedCount += 1;
    result.skipped.push(s);
  };
  let processed = 0;
  for (const u of units) {
    const label = u.kind === "bundle" ? (loaded.bundles.get(u.bundleId)?.name ?? "Bundle") : u.name;
    if (processed >= REORDER_MAX_UNITS) {
      skip({ name: label, reason: "too_many_items", message: "Too many items to reorder at once.", bundle: u.kind === "bundle" });
      continue;
    }
    processed += 1;
    if (u.kind === "bundle") {
      const b = loaded.bundles.get(u.bundleId);
      if (!b || !b.isActive) skip({ name: label, reason: "bundle_retired", message: `${label} is no longer available.`, bundle: true });
      else if (!deps.bundleCart) skip({ name: label, reason: "bundle_unavailable", message: `${label} can't be re-added yet.`, bundle: true });
      else {
        const r = await deps.bundleCart.addBundleToCart(tenantId, owner, u.bundleId, u.qty);
        if (r.ok) result.addedCount += 1;
        else skip({ name: label, reason: "bundle_unavailable", message: r.message ?? `${label} can't be re-added right now.`, bundle: true });
      }
      continue;
    }
    let out: AddToCartOutcome;
    try {
      const have = loaded.inCart.get(u.productId) ?? 0;
      if (have >= u.qty) {
        result.addedCount += 1; // already in the cart at (or above) the original quantity: nothing to add
        continue;
      }
      out = await deps.addToCart(tenantId, owner, u.productId, u.qty - have);
    } catch {
      skip({ name: u.name, reason: "not_available", message: `${u.name} couldn't be added.` });
      continue;
    }
    if (!out.ok) {
      skip({ name: u.name, reason: out.error, message: out.message });
      continue;
    }
    result.addedCount += 1;
    if (out.capped && out.quantity < u.qty) result.adjusted.push(u.name);
    // OrderItem.price is the unit price CHARGED (12.4: may be a volume tier), so compare against the price the cart
    // will charge for the resulting line quantity, not the list price (else every volume buyer sees a false change).
    const live = loaded.products.get(u.productId);
    const now = live ? resolveUnitPrice({ price: live.price, priceBreaks: live.priceBreaks }, out.quantity, loaded.volumeEnabled) : undefined;
    if (now !== undefined && Math.round(now * 100) !== Math.round(u.price * 100)) result.priceChanges.push({ name: u.name, was: u.price, now });
  }
  return result;
}

export { reorderToastMessage } from "./reorder-messages";
