// Module 12.3 (SRS 3.14.9) - pure bundle rules (no Prisma/DB imports, safe in client components).

export const BUNDLE_MIN_CONSTITUENTS = 2;
export const BUNDLE_MAX_CONSTITUENTS = 20;
export const BUNDLE_MAX_UNITS_PER_CONSTITUENT = 100;
export const BUNDLE_MAX_CART_QUANTITY = 20;
export const BUNDLE_NAME_MAX = 120;
export const BUNDLE_PRICE_MAX = 9_999_999.99;
/** Max bundles per tenant, by plan. Startup has none (feature is Standard+). */
export const BUNDLE_LIMIT_BY_PLAN = { startup: 0, standard: 25, business: 200 } as const;

export type BundleConstituentInput = { productId: string; quantity: number };
export type BundleInput = {
  name: string;
  description: string | null;
  image: string | null;
  price: number;
  isActive: boolean;
  items: BundleConstituentInput[];
};

const toMinor = (n: number) => Math.round(n * 100);

export function parseBundleInput(raw: unknown): { ok: true; data: BundleInput } | { ok: false; field: string; message: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, field: "body", message: "Invalid request." };
  const b = raw as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return { ok: false, field: "name", message: "Give the bundle a name." };
  if (name.length > BUNDLE_NAME_MAX) return { ok: false, field: "name", message: `Name can be at most ${BUNDLE_NAME_MAX} characters.` };
  const price = typeof b.price === "number" ? b.price : typeof b.price === "string" && b.price.trim() !== "" ? Number(b.price) : NaN;
  if (!Number.isFinite(price) || price <= 0) return { ok: false, field: "price", message: "Bundle price must be greater than zero." };
  if (price > BUNDLE_PRICE_MAX || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
    return { ok: false, field: "price", message: "Bundle price must have at most 2 decimal places." };
  }
  if (!Array.isArray(b.items)) return { ok: false, field: "items", message: `A bundle needs at least ${BUNDLE_MIN_CONSTITUENTS} products.` };
  const seen = new Set<string>();
  const items: BundleConstituentInput[] = [];
  for (const it of b.items as unknown[]) {
    const r = (it ?? {}) as Record<string, unknown>;
    const productId = typeof r.productId === "string" ? r.productId : "";
    const quantity = typeof r.quantity === "number" ? r.quantity : Number(r.quantity);
    if (!productId) return { ok: false, field: "items", message: "Every constituent needs a product." };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > BUNDLE_MAX_UNITS_PER_CONSTITUENT) {
      return { ok: false, field: "items", message: `Quantity must be a whole number from 1 to ${BUNDLE_MAX_UNITS_PER_CONSTITUENT}.` };
    }
    if (seen.has(productId)) return { ok: false, field: "items", message: "A product can appear only once in a bundle - raise its quantity instead." };
    seen.add(productId);
    items.push({ productId, quantity });
  }
  if (items.length < BUNDLE_MIN_CONSTITUENTS) {
    return { ok: false, field: "items", message: `A bundle needs at least ${BUNDLE_MIN_CONSTITUENTS} different products - a bundle of one is just a product.` };
  }
  if (items.length > BUNDLE_MAX_CONSTITUENTS) {
    return { ok: false, field: "items", message: `A bundle can have at most ${BUNDLE_MAX_CONSTITUENTS} products.` };
  }
  const description = typeof b.description === "string" && b.description.trim() ? b.description.trim().slice(0, 2000) : null;
  const image = typeof b.image === "string" && /^https:\/\//.test(b.image.trim()) ? b.image.trim().slice(0, 1000) : null;
  return { ok: true, data: { name, description, image, price: toMinor(price) / 100, isActive: b.isActive !== false, items } };
}

/** Individual total (minor units safe) and savings for the editor comparison line and server price rule. */
export function bundleSavings(items: { price: number; quantity: number }[], bundlePrice: number) {
  const totalMinor = items.reduce((s, i) => s + toMinor(i.price) * i.quantity, 0);
  const priceMinor = toMinor(bundlePrice);
  const savingsMinor = totalMinor - priceMinor;
  return {
    individualTotal: totalMinor / 100,
    savings: savingsMinor / 100,
    savingsPercent: totalMinor > 0 ? Math.round((savingsMinor / totalMinor) * 1000) / 10 : 0,
    exceedsTotal: priceMinor > totalMinor,
  };
}

/**
 * Splits ONE bundle's price across its constituent rows (pro rata by list price) into per-unit
 * OrderItem prices. Only a presentation of the bundle price on OrderItem rows - the amount charged
 * is always Bundle.price (never these). Rounded to cents.
 */
export function allocateBundleUnitPrices(
  bundlePrice: number,
  items: { productId: string; price: number; quantity: number }[]
): Map<string, number> {
  const totalMinor = items.reduce((s, i) => s + toMinor(i.price) * i.quantity, 0);
  const out = new Map<string, number>();
  for (const i of items) {
    const share = totalMinor > 0 ? (toMinor(i.price) * i.quantity) / totalMinor : 1 / items.length;
    out.set(i.productId, Math.round((toMinor(bundlePrice) * share) / i.quantity) / 100);
  }
  return out;
}

export type ConstituentState = { productId: string; name: string; quantity: number; stock: number; isActive: boolean; archived: boolean };
export type BundleAvailability = {
  available: boolean;
  /** How many whole bundles current stock can supply (0 when unavailable). */
  maxUnits: number;
  reason: null | "inactive" | "constituent_unavailable" | "needs_attention";
  blocking: { productId: string; name: string }[];
};

/** Pure availability rule. Live inputs only - never cached. */
export function evaluateAvailability(
  bundle: { isActive: boolean },
  constituents: ConstituentState[],
  requestedUnits = 1
): BundleAvailability {
  if (!bundle.isActive) return { available: false, maxUnits: 0, reason: "inactive", blocking: [] };
  if (constituents.length === 0) return { available: false, maxUnits: 0, reason: "constituent_unavailable", blocking: [] };
  const blocking: { productId: string; name: string }[] = [];
  let maxUnits = Infinity;
  for (const c of constituents) {
    const sellable = c.isActive && !c.archived;
    const units = sellable && c.quantity > 0 ? Math.floor(Math.max(0, c.stock) / c.quantity) : 0;
    if (!sellable || units < Math.max(1, requestedUnits)) blocking.push({ productId: c.productId, name: c.name });
    maxUnits = Math.min(maxUnits, units);
  }
  if (!Number.isFinite(maxUnits)) maxUnits = 0;
  if (blocking.length > 0) {
    return {
      available: false,
      maxUnits,
      reason: constituents.some((c) => c.archived || !c.isActive) ? "needs_attention" : "constituent_unavailable",
      blocking,
    };
  }
  return { available: true, maxUnits, reason: null, blocking: [] };
}

export type SessionOrderItem = {
  name: string;
  price: number;
  quantity: number;
  bundleId?: string | null;
  bundleQuantity?: number | null;
  bundleUnitPrice?: number | null;
  bundleName?: string | null;
};

/**
 * Stripe line construction (Module 8.2 branch). Non-bundle rows pass through unchanged; all rows of
 * one bundle collapse into ONE line at the snapshotted Bundle.price x bundleQuantity - never the
 * sum of constituent prices.
 */
export function collapseBundleLines(items: SessionOrderItem[]): { name: string; price: number; quantity: number }[] {
  const lines: { name: string; price: number; quantity: number }[] = [];
  const seen = new Set<string>();
  for (const i of items) {
    if (i.bundleId && i.bundleUnitPrice != null && i.bundleQuantity) {
      if (seen.has(i.bundleId)) continue;
      seen.add(i.bundleId);
      lines.push({ name: `${i.bundleName ?? "Bundle"} (bundle)`, price: i.bundleUnitPrice, quantity: i.bundleQuantity });
    } else {
      lines.push({ name: i.name, price: i.price, quantity: i.quantity });
    }
  }
  return lines;
}
