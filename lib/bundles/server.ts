import { Prisma, type PlanTier } from "@prisma/client";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { withTenantContext } from "@/lib/auth-db";
import type { CartOwner } from "@/lib/cart/cart";
import {
  BUNDLE_LIMIT_BY_PLAN,
  BUNDLE_MAX_CART_QUANTITY,
  BUNDLE_MIN_CONSTITUENTS,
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
  | "invalid_replacement"
  | "duplicate_name"
  | "too_few_items";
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
      product: { select: { name: true, price: true, currency: true, stock: true, isActive: true, archivedAt: true, images: true, requiresApplicatorCredential: true, regulatoryClass: true, approvedLabelUrl: true } },
    },
  },
} satisfies Prisma.BundleSelect;
type LoadedBundle = Prisma.BundleGetPayload<{ select: typeof bundleSelect }>;

/**
 * F-2138: SRS 3.3.2 — a restricted_use product is only sellable with a valid approved label on file. The same rule applies to a
 * product sitting inside a bundle: without it the bundle must not be addable or purchasable.
 */
export function labelAllowsSale(p: { regulatoryClass: string; approvedLabelUrl: string | null }): boolean {
  return p.regulatoryClass !== "restricted_use" || safeImageUrl(p.approvedLabelUrl) !== null;
}

function constituentsOf(b: LoadedBundle): ConstituentState[] {
  return b.bundleItems.map((i) => ({
    productId: i.productId,
    name: i.product.name,
    quantity: i.quantity,
    stock: i.product.stock,
    isActive: i.product.isActive && labelAllowsSale(i.product),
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
    take: ids ? ids.length : 500,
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
  // Defence in depth beneath parseBundleInput (the HTTP layer): a "bundle of one" is just a product, and the
  // purchase / allocation maths assume at least two constituents, so no caller can persist one.
  if (new Set(input.items.map((i) => i.productId)).size < BUNDLE_MIN_CONSTITUENTS) {
    throw new BundleRuleError("too_few_items", `A bundle needs at least ${BUNDLE_MIN_CONSTITUENTS} different products.`, "items");
  }
  const products = await tx.product.findMany({
    where: { tenantId, id: { in: input.items.map((i) => i.productId) } },
    select: { id: true, name: true, price: true, currency: true, isActive: true, archivedAt: true, regulatoryClass: true, approvedLabelUrl: true },
  });
  if (products.length !== input.items.length) throw new BundleRuleError("product_unavailable", "One of the selected products no longer exists.", "items");
  for (const p of products) {
    if (!p.isActive || p.archivedAt) throw new BundleRuleError("product_unavailable", `"${p.name}" is not an active product.`, "items");
    if (!labelAllowsSale(p)) throw new BundleRuleError("product_unavailable", `"${p.name}" is a restricted-use product without an approved label, so it cannot be sold in a bundle.`, "items");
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

// Two kits with the same name are indistinguishable in the list, the cart and order emails (products and
// categories already enforce unique names), so bundles do too (case-insensitive).
async function assertUniqueName(tx: Tx, tenantId: string, name: string, excludeId?: string) {
  const dup = await tx.bundle.findFirst({
    where: { tenantId, name: { equals: name, mode: "insensitive" }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (dup) throw new BundleRuleError("duplicate_name", `A bundle named "${name}" already exists.`, "name");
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
    await assertUniqueName(tx, tenantId, input.name);
    await validateConstituents(tx, tenantId, input);
    const bundle = await tx.bundle.create({
      data: {
        tenantId,
        name: input.name,
        description: input.description ?? null,
        image: input.image ?? null,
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
    await assertUniqueName(tx, tenantId, input.name, bundleId);
    await validateConstituents(tx, tenantId, input);
    await tx.bundleItem.deleteMany({ where: { bundleId } });
    await tx.bundleItem.createMany({ data: input.items.map((i) => ({ tenantId, bundleId, productId: i.productId, quantity: i.quantity })) });
    // Every constituent was just validated as active, so any previous flag is resolved.
    await tx.bundle.update({
      where: { id: bundleId },
      data: {
        name: input.name,
        // undefined = field not sent by the editor: keep the stored description/image (Prisma ignores undefined).
        description: input.description,
        image: input.image,
        bundlePrice: new Prisma.Decimal(input.price.toFixed(2)),
        isActive: input.isActive,
        needsAttention: false,
        items: itemsJson(input),
      },
    });
    // Race guard: a constituent archived concurrently (after validateConstituents read it) has its
    // flag write queued behind this Bundle row lock; re-checking here covers the already-committed case.
    const nowBad = await tx.bundleItem.count({ where: { bundleId, product: { OR: [{ isActive: false }, { archivedAt: { not: null } }] } } });
    if (nowBad > 0) await tx.bundle.update({ where: { id: bundleId }, data: { needsAttention: true } });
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
      select: { name: true, price: true, currency: true, isActive: true, archivedAt: true, regulatoryClass: true, approvedLabelUrl: true },
    });
    if (!target || !target.isActive || target.archivedAt) throw new BundleRuleError("product_unavailable", "Choose an active product.", "productId");
    if (!labelAllowsSale(target)) throw new BundleRuleError("product_unavailable", `"${target.name}" is a restricted-use product without an approved label, so it cannot be sold in a bundle.`, "productId");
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
    // Every referencing bundle (an inactive one too: reactivation is blocked while a constituent is archived,
    // so the owner needs the Replace / Retire panel for it as well).
    where: { tenantId, bundleItems: { some: { productId: { in: productIds } } } },
    data: { needsAttention: true },
  });
  return r.count;
}

/**
 * F-2139: a constituent's list price changed, so re-check every bundle that holds it. A bundle priced above the sum of its parts is flagged
 * needsAttention (and hidden from the storefront list until the owner fixes it). Returns the number of bundles flagged now.
 */
export async function flagOverpricedBundles(tx: Tx, tenantId: string, productId: string): Promise<number> {
  const rows = await tx.bundle.findMany({
    where: { tenantId, bundleItems: { some: { productId } } },
    select: { id: true, bundlePrice: true, bundleItems: { select: { quantity: true, product: { select: { price: true } } } } },
  });
  const over = rows.filter((b) => bundleSavings(b.bundleItems.map((i) => ({ price: Number(i.product.price), quantity: i.quantity })), Number(b.bundlePrice)).exceedsTotal);
  if (over.length === 0) return 0;
  const r = await tx.bundle.updateMany({ where: { tenantId, id: { in: over.map((b) => b.id) } }, data: { needsAttention: true } });
  return r.count;
}

/**
 * F-2146: the kits a product page may advertise: active, not flagged, and available right now (every constituent in stock), newest first.
 * Reads a few more than the display limit so a sold-out kit does not leave the strip short.
 */
export async function listAvailableKitsForProduct(tenantId: string, productId: string, limit = 3): Promise<{ id: string; name: string }[]> {
  return withTenantContext(tenantId, async (tx) => {
    const candidates = await tx.bundle.findMany({
      where: { tenantId, isActive: true, needsAttention: false, bundleItems: { some: { productId } } },
      select: { id: true },
      orderBy: { createdAt: "desc" },
      take: 12,
    });
    if (candidates.length === 0) return [];
    const loaded = await loadBundles(tx, tenantId, candidates.map((c) => c.id));
    const byId = new Map(loaded.map((b) => [b.id, b]));
    return candidates
      .map((c) => byId.get(c.id))
      .filter((b): b is LoadedBundle => b !== undefined && availabilityOf(b, 1).available)
      .slice(0, limit)
      .map((b) => ({ id: b.id, name: b.name }));
  });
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
  constituents: { productId: string; name: string; quantity: number; image: string | null; unitPrice: number }[];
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
    constituents: b.bundleItems.map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity, image: i.product.images[0] ?? null, unitPrice: Number(i.product.price) })),
  };
}

/** Storefront list: its OWN plan check (sub-Standard tenants never show bundles, even with isActive rows). */
export async function listStorefrontBundles(tenantId: string): Promise<StorefrontBundle[]> {
  return withTenantContext(tenantId, async (tx) => {
    if (!(await planAllowsBundles(tx, tenantId))) return [];
    // F-2141: the cap is the largest plan limit (Business: 200), so every bundle a tenant can have is listed and the banner count is true.
    // F-2139: a bundle flagged needsAttention (priced above its parts, or a constituent archived) is hidden until the owner fixes it.
    const rows = await tx.bundle.findMany({ where: { tenantId, isActive: true, needsAttention: false }, select: bundleSelect, orderBy: { createdAt: "desc" }, take: BUNDLE_LIMIT_BY_PLAN.business });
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

export type AddBundleOutcome = { ok: true; quantity: number; capped: boolean } | { ok: false; reason: string; message: string };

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
      // Deliberately NON-empty (a no-op write of the unchanged tenantId): with `update: {}` Prisma downgrades the
      // upsert to SELECT-then-INSERT, so two simultaneous first adds of a new customer/guest race into a unique
      // violation (P2002 -> 500). lib/cart/cart.ts upsertCartId documents the same rule.
      update: { tenantId },
      select: { id: true },
    });
    // Serialise concurrent adds to ONE cart (double-click / two tabs): without the row lock two requests both read
    // the same quantity and the later write silently drops the earlier add (lost update).
    await tx.$executeRaw`SELECT 1 FROM "Cart" WHERE id = ${cart.id} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const existing = await tx.bundleCartItem.findUnique({ where: { cartId_bundleId: { cartId: cart.id, bundleId } }, select: { quantity: true, addedPrice: true } });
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
      // F-2144: the first add records the price the customer saw; a later quantity change keeps it (the notice compares against it).
      create: { tenantId, cartId: cart.id, bundleId, quantity: next, addedPrice: Number(b.bundlePrice).toFixed(2) },
      update: { quantity: next, ...(existing?.addedPrice == null ? { addedPrice: Number(b.bundlePrice).toFixed(2) } : {}) },
    });
    // Cart content changed: move Cart.updatedAt so the abandoned-cart reminder (12.5) re-arms.
    await tx.$executeRaw`UPDATE "Cart" SET "updatedAt" = now() WHERE id = ${cart.id} AND "tenantId" = ${tenantId}`;
    return { ok: true, quantity: next, capped: (existing?.quantity ?? 0) + quantity > BUNDLE_MAX_CART_QUANTITY };
  });
}

export async function removeBundleFromCart(tenantId: string, owner: CartOwner, bundleId: string) {
  return removeBundleFromCartTouching(tenantId, owner, bundleId);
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
  constituents: { productId: string; name: string; quantity: number; listPrice: number; /** live Product.stock (A-005 combined-demand check) */ stock: number; /** F-2137: a restricted constituent makes the whole bundle licence-gated */ requiresApplicatorCredential: boolean }[];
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
      constituents: (b?.bundleItems ?? []).map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity, listPrice: Number(i.product.price), stock: i.product.stock, requiresApplicatorCredential: i.product.requiresApplicatorCredential })),
      availability: av,
    };
  });
}

// ---- Cart page (storefront /cart) ----------------------------------------------------------------

export type CartBundleView = {
  bundleId: string;
  name: string;
  image: string | null;
  quantity: number;
  unitPrice: number;
  /** F-2144: the bundle price when the line was added (null for legacy rows), and whether the live price differs from it. */
  addedPrice: number | null;
  priceChanged: boolean;
  currency: string;
  constituents: { productId: string; name: string; quantity: number; requiresApplicatorCredential: boolean }[];
  /** Live availability for the CURRENT cart quantity. */
  available: boolean;
  /** Whole bundles the current stock can supply (stepper ceiling; capped at the cart maximum). */
  maxUnits: number;
  reason: BundleAvailability["reason"];
  blockingNames: string[];
};

/** Bundle lines of a cart for the /cart page, with live availability (read inside the caller's tx). */
export async function readCartBundleViews(tx: Tx, tenantId: string, cartId: string): Promise<CartBundleView[]> {
  const rows = await tx.bundleCartItem.findMany({ where: { cartId, tenantId }, orderBy: { createdAt: "asc" }, take: 50, select: { bundleId: true, quantity: true, addedPrice: true } });
  if (rows.length === 0) return [];
  const bundles = await loadBundles(tx, tenantId, rows.map((r) => r.bundleId));
  const byId = new Map(bundles.map((b) => [b.id, b]));
  const planOk = await planAllowsBundles(tx, tenantId);
  return rows.flatMap((r) => {
    const b = byId.get(r.bundleId);
    if (!b) return []; // deleted between the read and now: nothing to show
    const av: BundleAvailability = planOk ? availabilityOf(b, r.quantity) : { available: false, maxUnits: 0, reason: "inactive", blocking: [] };
    return [
      {
        bundleId: b.id,
        name: b.name,
        image: b.image ?? b.bundleItems.find((i) => i.product.images[0])?.product.images[0] ?? null,
        quantity: r.quantity,
        unitPrice: Number(b.bundlePrice),
        addedPrice: r.addedPrice === null ? null : Number(r.addedPrice),
        priceChanged: r.addedPrice !== null && Math.round(Number(r.addedPrice) * 100) !== Math.round(Number(b.bundlePrice) * 100),
        currency: b.bundleItems[0]?.product.currency ?? "USD",
        constituents: b.bundleItems.map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity, requiresApplicatorCredential: i.product.requiresApplicatorCredential })),
        available: av.available,
        maxUnits: Math.min(av.maxUnits, BUNDLE_MAX_CART_QUANTITY),
        reason: av.reason,
        blockingNames: av.blocking.map((x) => x.name),
      },
    ];
  });
}

export async function getCartBundleViews(tenantId: string, cartId: string): Promise<CartBundleView[]> {
  return withTenantContext(tenantId, (tx) => readCartBundleViews(tx, tenantId, cartId));
}

/**
 * Cart-view cleanup (counterpart of Module 7.4's removeStaleCartItems): deletes bundle lines whose
 * bundle was deactivated/retired or whose tenant no longer has the Bundles feature. A single
 * DELETE ... RETURNING, so two concurrent views never both announce the same removal. Bundles that
 * merely have an archived/out-of-stock constituent are KEPT (shown with a warning instead).
 */
export async function removeStaleBundleLines(tenantId: string, cartId: string): Promise<{ removedNames: string[] }> {
  if (typeof cartId !== "string" || cartId.length === 0 || cartId.length > 64) return { removedNames: [] };
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ name: string }[]>`
      DELETE FROM "BundleCartItem" bci
      USING "Bundle" b
      WHERE bci."bundleId" = b."id"
        AND bci."cartId" = ${cartId}
        AND bci."tenantId" = ${tenantId}
        AND (b."isActive" = false
             OR COALESCE((SELECT t."plan"::text FROM "Tenant" t WHERE t."id" = ${tenantId}), 'startup') = 'startup')
      RETURNING b."name"::text AS "name"`
  );
  return { removedNames: rows.map((r) => r.name).sort((a, b) => a.localeCompare(b)) };
}

export type UpdateBundleQtyOutcome =
  | { ok: true; quantity: number; capped: boolean }
  | { ok: false; error: "not_found" | "invalid_quantity" | "out_of_stock"; message: string };

/** Sets the quantity of a bundle line in the OWNER's cart (looked up via the owner, never a client cart id). */
export async function updateBundleCartQuantity(tenantId: string, owner: CartOwner, bundleId: unknown, quantity: unknown): Promise<UpdateBundleQtyOutcome> {
  if (typeof bundleId !== "string" || bundleId.length === 0 || bundleId.length > 64) return { ok: false, error: "not_found", message: "That bundle is no longer in your cart." };
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, error: "invalid_quantity", message: `Choose a quantity between 1 and ${BUNDLE_MAX_CART_QUANTITY}.` };
  }
  return withTenantContext(tenantId, async (tx): Promise<UpdateBundleQtyOutcome> => {
    const cartWhere = owner.customerId ? { tenantId, customerId: owner.customerId } : { tenantId, anonymousId: owner.anonymousId };
    const line = await tx.bundleCartItem.findFirst({ where: { bundleId, tenantId, cart: cartWhere }, select: { id: true, cartId: true } });
    if (!line) return { ok: false, error: "not_found", message: "That bundle is no longer in your cart." };
    const [b] = await loadBundles(tx, tenantId, [bundleId]);
    if (!b || !b.isActive || !(await planAllowsBundles(tx, tenantId))) return { ok: false, error: "not_found", message: "This bundle is no longer available." };
    const want = Math.min(quantity, BUNDLE_MAX_CART_QUANTITY);
    const av = availabilityOf(b, 1);
    if (!av.available) return { ok: false, error: "out_of_stock", message: "This bundle is out of stock." };
    const next = Math.min(want, av.maxUnits);
    await tx.bundleCartItem.update({ where: { id: line.id }, data: { quantity: next } });
    await tx.$executeRaw`UPDATE "Cart" SET "updatedAt" = now() WHERE id = ${line.cartId} AND "tenantId" = ${tenantId}`;
    return { ok: true, quantity: next, capped: next < quantity };
  });
}

/** Idempotent removal; also bumps Cart.updatedAt so abandoned-cart content-change logic sees the edit. */
export async function removeBundleFromCartTouching(tenantId: string, owner: CartOwner, bundleId: unknown): Promise<{ removed: boolean }> {
  if (typeof bundleId !== "string" || bundleId.length === 0 || bundleId.length > 64) return { removed: false };
  return withTenantContext(tenantId, async (tx) => {
    const cartWhere = owner.customerId ? { tenantId, customerId: owner.customerId } : { tenantId, anonymousId: owner.anonymousId };
    const cart = await tx.cart.findFirst({ where: cartWhere, select: { id: true } });
    if (!cart) return { removed: false };
    const r = await tx.bundleCartItem.deleteMany({ where: { bundleId, tenantId, cartId: cart.id } });
    if (r.count > 0) await tx.$executeRaw`UPDATE "Cart" SET "updatedAt" = now() WHERE id = ${cart.id} AND "tenantId" = ${tenantId}`;
    return { removed: r.count > 0 };
  });
}
