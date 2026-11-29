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
  /** undefined = the caller did not send the field (an edit keeps the stored value); null = clear it. */
  description?: string | null;
  image?: string | null;
  price: number;
  isActive: boolean;
  items: BundleConstituentInput[];
};

import { toMinor as toMinorUnits } from "@/lib/orders/money";

// Bundle prices are stored in the tenant currency with 2 decimals; every figure below is computed in integer minor units.
const toMinor = (n: number) => toMinorUnits(n, "USD");

export function parseBundleInput(raw: unknown): { ok: true; data: BundleInput } | { ok: false; field: string; message: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, field: "body", message: "Invalid request." };
  const b = raw as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return { ok: false, field: "name", message: "Give the bundle a name." };
  if (name.length > BUNDLE_NAME_MAX) return { ok: false, field: "name", message: `Name can be at most ${BUNDLE_NAME_MAX} characters.` };
  const price = typeof b.price === "number" ? b.price : typeof b.price === "string" && /^(\d+\.?\d*|\.\d+)$/.test(b.price.trim()) ? Number(b.price) : NaN; // plain decimals only: Number() would also accept "0x10" / "1e1"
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
  const description = !("description" in b) ? undefined : typeof b.description === "string" && b.description.trim() ? b.description.trim().slice(0, 2000) : null;
  const image = !("image" in b) ? undefined : typeof b.image === "string" && /^https:\/\//.test(b.image.trim()) ? b.image.trim().slice(0, 1000) : null;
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
    // Integer math, rounded DOWN (never overstate a saving: 99.99% shows as 99%).
    savingsPercent: totalMinor > 0 ? Math.floor((savingsMinor * 100) / totalMinor) : 0,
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
  const bundleMinor = toMinor(bundlePrice);
  const minor = new Map<string, number>();
  for (const i of items) {
    const share = totalMinor > 0 ? (toMinor(i.price) * i.quantity) / totalMinor : 1 / items.length;
    minor.set(i.productId, Math.round((bundleMinor * share) / i.quantity));
  }
  // Rounding residual: push it onto one row so the rows sum EXACTLY to the bundle price (finance
  // top-products sums price x quantity). A qty-1 row absorbs any cents; otherwise a row whose
  // quantity divides the residual. If neither exists the sub-cent-per-unit drift is left as is.
  const residual = bundleMinor - items.reduce((s, i) => s + (minor.get(i.productId) ?? 0) * i.quantity, 0);
  if (residual !== 0) {
    const byPrice = [...items].sort((x, y) => y.price - x.price);
    const pick =
      byPrice.find((i) => i.quantity === 1 && (minor.get(i.productId) ?? 0) + residual >= 0) ??
      byPrice.find((i) => residual % i.quantity === 0 && (minor.get(i.productId) ?? 0) + residual / i.quantity >= 0);
    if (pick) minor.set(pick.productId, (minor.get(pick.productId) ?? 0) + residual / pick.quantity);
    else if (items.length > 1) {
      // Neither single row fits (e.g. a 1-cent qty-1 row cannot absorb -2): shift a few cents between TWO rows so
      // q_i*d_i + q_j*d_j = residual, smallest shifts first, no unit price below zero.
      let best: { i: number; j: number; di: number; dj: number; cost: number } | null = null;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          for (let di = -12; di <= 12; di++) {
            const rest = residual - di * items[i].quantity;
            if (rest % items[j].quantity !== 0) continue;
            const dj = rest / items[j].quantity;
            if (Math.abs(dj) > 12) continue;
            if ((minor.get(items[i].productId) ?? 0) + di < 0 || (minor.get(items[j].productId) ?? 0) + dj < 0) continue;
            const cost = Math.abs(di) + Math.abs(dj);
            if (!best || cost < best.cost) best = { i, j, di, dj, cost };
          }
        }
      }
      if (best) {
        minor.set(items[best.i].productId, (minor.get(items[best.i].productId) ?? 0) + best.di);
        minor.set(items[best.j].productId, (minor.get(items[best.j].productId) ?? 0) + best.dj);
      }
    }
  }
  const out = new Map<string, number>();
  for (const [k, v] of minor) out.set(k, v / 100);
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
  /** F-1020: Stripe product tax code of a loose line (bundle lines use the default). */
  taxCode?: string | null;
};

/**
 * Stripe line construction (Module 8.2 branch). Non-bundle rows pass through unchanged; all rows of
 * one bundle collapse into ONE line at the snapshotted Bundle.price x bundleQuantity - never the
 * sum of constituent prices.
 */
export function collapseBundleLines(items: SessionOrderItem[]): { name: string; price: number; quantity: number; taxCode?: string | null }[] {
  const lines: { name: string; price: number; quantity: number; taxCode?: string | null }[] = [];
  const seen = new Set<string>();
  for (const i of items) {
    if (i.bundleId && i.bundleUnitPrice != null && i.bundleQuantity) {
      if (seen.has(i.bundleId)) continue;
      seen.add(i.bundleId);
      lines.push({ name: `${i.bundleName ?? "Bundle"} (bundle)`, price: i.bundleUnitPrice, quantity: i.bundleQuantity });
    } else {
      lines.push({ name: i.name, price: i.price, quantity: i.quantity, ...(i.taxCode ? { taxCode: i.taxCode } : {}) });
    }
  }
  return lines;
}

export type GroupableItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
  bundleId?: string | null;
  bundleName?: string | null;
  bundleQuantity?: number | null;
  bundleUnitPrice?: number | null;
};
export type GroupedLine<T extends GroupableItem> =
  | { kind: "item"; item: T }
  | { kind: "bundle"; bundleId: string; name: string; quantity: number; unitPrice: number; total: number; constituents: T[] };

/**
 * Presentation grouping (orders + invoices): OrderItem rows sharing a bundleId collapse into ONE
 * line at the snapshotted Bundle.price x bundleQuantity (the amount actually charged, counted once).
 * Plain rows pass through; order of first appearance is kept. Rows missing the snapshot fall back
 * to plain rows so totals can never be double counted or dropped.
 */
export function groupOrderLines<T extends GroupableItem>(items: T[]): GroupedLine<T>[] {
  const out: GroupedLine<T>[] = [];
  const idx = new Map<string, number>();
  for (const it of items) {
    if (it.bundleId && it.bundleUnitPrice != null && it.bundleQuantity) {
      const at = idx.get(it.bundleId);
      if (at !== undefined) {
        (out[at] as Extract<GroupedLine<T>, { kind: "bundle" }>).constituents.push(it);
        continue;
      }
      idx.set(it.bundleId, out.length);
      out.push({
        kind: "bundle",
        bundleId: it.bundleId,
        name: it.bundleName ?? "Bundle",
        quantity: it.bundleQuantity,
        unitPrice: it.bundleUnitPrice,
        total: (toMinor(it.bundleUnitPrice) * it.bundleQuantity) / 100,
        constituents: [it],
      });
    } else out.push({ kind: "item", item: it });
  }
  return out;
}
