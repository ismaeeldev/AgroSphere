import { Prisma, type PlanTier } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import type { CartOwner } from "@/lib/cart/cart";
import {
  BUNDLE_LIMIT_BY_PLAN,
  BUNDLE_MAX_CART_QUANTITY,
  bundleSavings,
  evaluateAvailability,
  type BundleAvailability,
  type BundleInput,
  type ConstituentState,
} from "./shared";

// Module 12.3 - bundle persistence and the stock-facing rules. Every function takes either an open
// tenant-scoped `tx` (composable, like Module 6.4's stock primitives) or opens withTenantContext
// itself. Stock mutation is NOT here: bundle purchases decrement through Module 6.5's
// transitionOrderStatus loop -> Module 6.4 decrementStock on the constituent OrderItem rows.

type Tx = Prisma.TransactionClient;

export type BundleError =
  | "not_found"
  | "limit_reached"
  | "product_unavailable"
  | "mixed_currency"
  | "price_exceeds_total"
  | "constituent_archived"
  | "not_flagged"
  | "invalid_replacement";
export class BundleRuleError extends Error {
  constructor(
    readonly code: BundleError,
    message: string,
    readonly field?: string
  ) {
    super(message);
    this.name = "BundleRuleError";
  }
}

const bundleSelect = {
  id: true,
  tenantId: true,
  name: true,
  description: true,
  image: true,
  bundlePrice: true,
  isActive: true,
  needsAttention: true,
  createdAt: true,
  bundleItems: {
    orderBy: { productId: "asc" as const },
    select: {
      productId: true,
      quantity: true,
      product: { select: { name: true, price: true, currency: true, stock: true, isActive: true, archivedAt: true, images: true } },
    },
  },
} satisfies Prisma.BundleSelect;
type LoadedBundle = Prisma.BundleGetPayload<{ select: typeof bundleSelect }>;

function constituentsOf(b: LoadedBundle): ConstituentState[] {
  return b.bundleItems.map((i) => ({
    productId: i.productId,
    name: i.product.name,
    quantity: i.quantity,
    stock: i.product.stock,
    isActive: i.product.isActive,
    archived: i.product.archivedAt !== null,
  }));
}

/** Live availability from constituent stock (qty x units per constituent). No caching anywhere. */
export function availabilityOf(b: LoadedBundle, units = 1): BundleAvailability {
  return evaluateAvailability(b, constituentsOf(b), units);
}

export async function loadBundles(tx: Tx, tenantId: string, ids?: string[]): Promise<LoadedBundle[]> {
  return tx.bundle.findMany({
    where: { tenantId, ...(ids ? { id: { in: ids } } : {}) },
    select: bundleSelect,
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Spec step 2. True only if the bundle exists for the tenant, isActive, and EVERY constituent is
 * sellable with stock >= quantity x units (so a constituent at zero blocks it the moment it hits 0).
 */
export async function isBundleAvailable(bundleId: string, tenantId: string, units = 1): Promise<boolean> {
  return withTenantContext(tenantId, async (tx) => {
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    return !!b && availabilityOf(b, units).available;
  });
}

export async function planAllowsBundles(tx: Tx, tenantId: string): Promise<PlanTier | null> {
  const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
  return t && BUNDLE_LIMIT_BY_PLAN[t.plan] > 0 ? t.plan : null;
}

async function validateConstituents(tx: Tx, tenantId: string, input: BundleInput) {
  const products = await tx.product.findMany({
    where: { tenantId, id: { in: input.items.map((i) => i.productId) } },
    select: { id: true, name: true, price: true, currency: true, isActive: true, archivedAt: true },
  });
  if (products.length !== input.items.length) throw new BundleRuleError("product_unavailable", "One of the selected products no longer exists.", "items");
  for (const p of products) {
    if (!p.isActive || p.archivedAt) throw new BundleRuleError("product_unavailable", `"${p.name}" is not an active product.`, "items");
  }
  if (new Set(products.map((p) => p.currency)).size > 1) {
    throw new BundleRuleError("mixed_currency", "All products in a bundle must share one currency.", "items");
  }
  const byId = new Map(products.map((p) => [p.id, p]));
  const sav = bundleSavings(input.items.map((i) => ({ price: Number(byId.get(i.productId)!.price), quantity: i.quantity })), input.price);
  if (sav.exceedsTotal) {
    throw new BundleRuleError("price_exceeds_total", `Bundle price can't be higher than the individual total (${sav.individualTotal.toFixed(2)}).`, "price");
  }
}

const itemsJson = (input: BundleInput) => input.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));

export async function createBundle(tenantId: string, input: BundleInput) {
  return withTenantContext(tenantId, async (tx) => {
    const plan = await planAllowsBundles(tx, tenantId);
    if (!plan) throw new BundleRuleError("limit_reached", "Bundles are available on the Standard plan and above.");
    // Serialise concurrent creates for the tenant so the per-plan cap cannot be raced past.
    await tx.$executeRaw`SELECT 1 FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const count = await tx.bundle.count({ where: { tenantId } });
    if (count >= BUNDLE_LIMIT_BY_PLAN[plan]) {
      throw new BundleRuleError("limit_reached", `Your plan allows up to ${BUNDLE_LIMIT_BY_PLAN[plan]} bundles.`);
    }
    await validateConstituents(tx, tenantId, input);
    const bundle = await tx.bundle.create({
      data: {
        tenantId,
        name: input.name,
        description: input.description,
        image: input.image,
        bundlePrice: new Prisma.Decimal(input.price.toFixed(2)),
        isActive: input.isActive,
        items: itemsJson(input),
        bundleItems: { create: input.items.map((i) => ({ tenantId, productId: i.productId, quantity: i.quantity })) },
      },
      select: { id: true },
    });
    return bundle.id;
  });
}

export async function updateBundle(tenantId: string, bundleId: string, input: BundleInput) {
  return withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Bundle" WHERE id = ${bundleId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) throw new BundleRuleError("not_found", "Bundle not found.");
    await validateConstituents(tx, tenantId, input);
    await tx.bundleItem.deleteMany({ where: { bundleId } });
    await tx.bundleItem.createMany({ data: input.items.map((i) => ({ tenantId, bundleId, productId: i.productId, quantity: i.quantity })) });
    // Every constituent was just validated as active, so any previous flag is resolved.
    await tx.bundle.update({
      where: { id: bundleId },
      data: {
        name: input.name,
        description: input.description,
        image: input.image,
        bundlePrice: new Prisma.Decimal(input.price.toFixed(2)),
        isActive: input.isActive,
        needsAttention: false,
        items: itemsJson(input),
      },
    });
  });
}

/** "Replace with another product": swap an archived constituent for an active one (same per-bundle quantity). */
export async function replaceConstituent(tenantId: string, bundleId: string, oldProductId: string, newProductId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Bundle" WHERE id = ${bundleId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) throw new BundleRuleError("not_found", "Bundle not found.");
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    const old = b.bundleItems.find((i) => i.productId === oldProductId);
    if (!old) throw new BundleRuleError("invalid_replacement", "That product is not part of this bundle.");
    if (b.bundleItems.some((i) => i.productId === newProductId)) {
      throw new BundleRuleError("invalid_replacement", "That product is already in this bundle.", "productId");
    }
    const next = b.bundleItems.map((i) => (i.productId === oldProductId ? { productId: newProductId, quantity: i.quantity } : { productId: i.productId, quantity: i.quantity }));
    const input: BundleInput = { name: b.name, description: b.description, image: b.image, price: Number(b.bundlePrice), isActive: b.isActive, items: next };
    // Other constituents may still be archived - validateConstituents only demands the swap target
    // plus the rest be active; if another is archived the flag legitimately stays.
    const others = b.bundleItems.filter((i) => i.productId !== oldProductId);
    const stillBad = others.some((i) => !i.product.isActive || i.product.archivedAt);
    const target = await tx.product.findFirst({
      where: { id: newProductId, tenantId },
      select: { name: true, price: true, currency: true, isActive: true, archivedAt: true },
    });
    if (!target || !target.isActive || target.archivedAt) throw new BundleRuleError("product_unavailable", "Choose an active product.", "productId");
    if (others.some((i) => i.product.currency !== target.currency)) throw new BundleRuleError("mixed_currency", "All products in a bundle must share one currency.");
    const sav = bundleSavings(
      next.map((i) => ({
        price: Number(i.productId === newProductId ? target.price : others.find((o) => o.productId === i.productId)!.product.price),
        quantity: i.quantity,
      })),
      input.price
    );
    if (sav.exceedsTotal) {
      throw new BundleRuleError("price_exceeds_total", `The bundle price is higher than the new individual total (${sav.individualTotal.toFixed(2)}). Edit the bundle price first.`, "price");
    }
    await tx.bundleItem.updateMany({ where: { bundleId, productId: oldProductId }, data: { productId: newProductId } });
    await tx.bundle.update({ where: { id: bundleId }, data: { needsAttention: stillBad, items: itemsJson(input) } });
    return { needsAttention: stillBad };
  });
}

/** "Retire this bundle": explicit tenant choice -> isActive=false, flag cleared. */
export async function retireBundle(tenantId: string, bundleId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const r = await tx.bundle.updateMany({ where: { id: bundleId, tenantId }, data: { isActive: false, needsAttention: false } });
    if (r.count === 0) throw new BundleRuleError("not_found", "Bundle not found.");
  });
}

export async function setBundleActive(tenantId: string, bundleId: string, isActive: boolean) {
  return withTenantContext(tenantId, async (tx) => {
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    if (!b) throw new BundleRuleError("not_found", "Bundle not found.");
    if (isActive && b.bundleItems.some((i) => !i.product.isActive || i.product.archivedAt)) {
      throw new BundleRuleError("constituent_archived", "Replace the archived product before reactivating this bundle.");
    }
    await tx.bundle.update({ where: { id: bundleId }, data: { isActive } });
  });
}

/** Archive-over-hard-delete (Module 6.4 pattern): a bundle with order history is only deactivated. */
export async function deleteBundle(tenantId: string, bundleId: string): Promise<{ kind: "deleted" | "deactivated" }> {
  return withTenantContext(tenantId, async (tx) => {
    const exists = await tx.bundle.findFirst({ where: { id: bundleId, tenantId }, select: { id: true } });
    if (!exists) throw new BundleRuleError("not_found", "Bundle not found.");
    const history = await tx.orderItem.count({ where: { bundleId } });
    if (history > 0) {
      await tx.bundle.update({ where: { id: bundleId }, data: { isActive: false, needsAttention: false } });
      return { kind: "deactivated" as const };
    }
    await tx.bundle.delete({ where: { id: bundleId } }); // BundleItem + BundleCartItem cascade
    return { kind: "deleted" as const };
  });
}

/**
 * Archival cascade (Module 12.3 step 5). Call inside the SAME transaction that archives the
 * product(s). A FLAG only - Bundle.isActive is never touched here.
 */
export async function flagBundlesForArchivedProducts(tx: Tx, tenantId: string, productIds: string[]): Promise<number> {
  if (productIds.length === 0) return 0;
  const r = await tx.bundle.updateMany({
    where: { tenantId, isActive: true, bundleItems: { some: { productId: { in: productIds } } } },
    data: { needsAttention: true },
  });
  return r.count;
}

export async function countBundlesNeedingAttention(tenantId: string): Promise<number> {
  return withTenantContext(tenantId, (tx) => tx.bundle.count({ where: { tenantId, needsAttention: true } }));
}

export async function isProductInAnyBundle(tx: Tx, tenantId: string, productId: string): Promise<boolean> {
  return (await tx.bundleItem.count({ where: { tenantId, productId } })) > 0;
}

// ---- Storefront reads ---------------------------------------------------------------------------

export type StorefrontBundle = {
  id: string;
  name: string;
  description: string | null;
  image: string | null;
  price: number;
  currency: string;
  individualTotal: number;
  savingsPercent: number;
  available: boolean;
  maxUnits: number;
  constituents: { productId: string; name: string; quantity: number }[];
};

function toStorefront(b: LoadedBundle): StorefrontBundle {
  const av = availabilityOf(b);
  const sav = bundleSavings(b.bundleItems.map((i) => ({ price: Number(i.product.price), quantity: i.quantity })), Number(b.bundlePrice));
  return {
    id: b.id,
    name: b.name,
    description: b.description,
    image: b.image ?? b.bundleItems.find((i) => i.product.images[0])?.product.images[0] ?? null,
    price: Number(b.bundlePrice),
    currency: b.bundleItems[0]?.product.currency ?? "USD",
    individualTotal: sav.individualTotal,
    savingsPercent: Math.max(0, sav.savingsPercent),
    available: av.available,
    maxUnits: av.maxUnits,
    constituents: b.bundleItems.map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity })),
  };
}

/** Storefront list: its OWN plan check (sub-Standard tenants never show bundles, even with isActive rows). */
export async function listStorefrontBundles(tenantId: string): Promise<StorefrontBundle[]> {
  return withTenantContext(tenantId, async (tx) => {
    if (!(await planAllowsBundles(tx, tenantId))) return [];
    const rows = await tx.bundle.findMany({ where: { tenantId, isActive: true }, select: bundleSelect, orderBy: { createdAt: "desc" }, take: 50 });
    return rows.map(toStorefront);
  });
}

/** Storefront detail. null = 404 (not found, inactive, other tenant, or plan no longer allows bundles). */
export async function getStorefrontBundle(tenantId: string, bundleId: string): Promise<StorefrontBundle | null> {
  return withTenantContext(tenantId, async (tx) => {
    if (!(await planAllowsBundles(tx, tenantId))) return null;
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    return b && b.isActive ? toStorefront(b) : null;
  });
}

// ---- Bundle cart lines --------------------------------------------------------------------------

export type AddBundleOutcome = { ok: true; quantity: number } | { ok: false; reason: string; message: string };

export async function addBundleToCart(tenantId: string, owner: CartOwner, bundleId: string, quantity: number): Promise<AddBundleOutcome> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > BUNDLE_MAX_CART_QUANTITY) {
    return { ok: false, reason: "invalid_quantity", message: `Choose a quantity between 1 and ${BUNDLE_MAX_CART_QUANTITY}.` };
  }
  return withTenantContext(tenantId, async (tx): Promise<AddBundleOutcome> => {
    if (!(await planAllowsBundles(tx, tenantId))) return { ok: false, reason: "not_available", message: "This bundle is no longer available." };
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    if (!b || !b.isActive) return { ok: false, reason: "not_available", message: "This bundle is no longer available." };
    const cart = await tx.cart.upsert({
      where: owner.customerId ? { tenantId_customerId: { tenantId, customerId: owner.customerId } } : { tenantId_anonymousId: { tenantId, anonymousId: owner.anonymousId! } },
      create: { tenantId, ...(owner.customerId ? { customerId: owner.customerId } : { anonymousId: owner.anonymousId }) },
      update: {},
      select: { id: true },
    });
    const existing = await tx.bundleCartItem.findUnique({ where: { cartId_bundleId: { cartId: cart.id, bundleId } }, select: { quantity: true } });
    const next = Math.min((existing?.quantity ?? 0) + quantity, BUNDLE_MAX_CART_QUANTITY);
    const av = availabilityOf(b, next);
    if (!av.available) {
      return {
        ok: false,
        reason: av.maxUnits > 0 ? "max_quantity_reached" : "out_of_stock",
        message: av.maxUnits > 0 ? `Only ${av.maxUnits} of this bundle can be supplied right now.` : "This bundle is out of stock.",
      };
    }
    await tx.bundleCartItem.upsert({
      where: { cartId_bundleId: { cartId: cart.id, bundleId } },
      create: { tenantId, cartId: cart.id, bundleId, quantity: next },
      update: { quantity: next },
    });
    return { ok: true, quantity: next };
  });
}

export async function removeBundleFromCart(tenantId: string, owner: CartOwner, bundleId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const cartWhere = owner.customerId ? { tenantId, customerId: owner.customerId } : { tenantId, anonymousId: owner.anonymousId };
    const r = await tx.bundleCartItem.deleteMany({ where: { bundleId, tenantId, cart: cartWhere } });
    return { removed: r.count > 0 };
  });
}

/** Adapter for Module 12.2's reorderFromOrder `bundleCart` seam. */
export const bundleCartAdapter = {
  addBundleToCart: (tenantId: string, owner: CartOwner, bundleId: string, quantity: number) =>
    addBundleToCart(tenantId, owner, bundleId, quantity).then((r) => (r.ok ? { ok: true as const } : { ok: false as const, reason: r.reason, message: r.message })),
};

export type CheckoutBundleLine = {
  cartItemId: string;
  bundleId: string;
  name: string;
  quantity: number;
  price: number;
  currency: string;
  constituents: { productId: string; name: string; quantity: number; listPrice: number }[];
  availability: BundleAvailability;
};

/** Checkout read (fresh every call): bundle lines in the customer's cart with live availability. */
export async function readCheckoutBundleLines(tx: Tx, tenantId: string, cartId: string): Promise<CheckoutBundleLine[]> {
  const rows = await tx.bundleCartItem.findMany({ where: { cartId, tenantId }, orderBy: { createdAt: "asc" }, select: { id: true, bundleId: true, quantity: true } });
  if (rows.length === 0) return [];
  const bundles = await loadBundles(tx, tenantId, rows.map((r) => r.bundleId));
  const byId = new Map(bundles.map((b) => [b.id, b]));
  const planOk = await planAllowsBundles(tx, tenantId);
  return rows.map((r) => {
    const b = byId.get(r.bundleId);
    const av: BundleAvailability =
      b && planOk ? availabilityOf(b, r.quantity) : { available: false, maxUnits: 0, reason: "inactive", blocking: [] };
    return {
      cartItemId: r.id,
      bundleId: r.bundleId,
      name: b?.name ?? "Bundle",
      quantity: r.quantity,
      price: b ? Number(b.bundlePrice) : 0,
      currency: b?.bundleItems[0]?.product.currency ?? "USD",
      constituents: (b?.bundleItems ?? []).map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity, listPrice: Number(i.product.price) })),
      availability: av,
    };
  });
}
