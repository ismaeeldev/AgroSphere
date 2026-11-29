// ============================================================================================
// Module 12.4 (SRS 3.14.10) - volume / tiered pricing. PURE (no I/O, no request context).
//
// All arithmetic is in integer minor units (cents). Product.price / tier prices are 2-decimal
// major-unit values, so `toCents` is exact for every stored value. A line total is
// unitCents x quantity - an integer product - so the sum of line totals always equals the order
// subtotal with zero rounding drift. Tier price is ABSOLUTE in storage; percent-off is only an
// editor convenience resolved to an absolute price with ONE rounding (percentToTierPrice).
//
// Plan gate: volume pricing is Standard+. `volumePricingEnabled` is false below that, in which
// case every resolver ignores priceBreaks (leftover data after a downgrade never applies).
// ============================================================================================

export const MAX_PRICE_BREAKS_PER_PRODUCT = 10;
export const MAX_TIER_MIN_QTY = 100000;
/** F-2147: a cart line can never exceed 999 (lib/cart/cart.ts MAX_LINE_QUANTITY), so a tier starting above it could never be reached. */
export const MAX_TIER_START_QTY = 999;
export const MAX_GROUP_ORDER_MEMBERS = 50;

export interface PriceBreak {
  minQty: number;
  /** Absolute unit price, major units, 2 decimals. */
  price: number;
}

export const toCents = (major: number): number => Math.round(major * 100);
export const fromCents = (cents: number): number => cents / 100;

/** Tolerant reader: stored JSON -> clean ascending tiers. Malformed rows are dropped, never thrown. */
export function parsePriceBreaks(raw: unknown): PriceBreak[] {
  if (!Array.isArray(raw)) return [];
  const out: PriceBreak[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const minQty = Number((r as { minQty?: unknown }).minQty);
    const price = Number((r as { price?: unknown }).price);
    if (!Number.isInteger(minQty) || minQty < 1 || !Number.isFinite(price) || price <= 0) continue;
    out.push({ minQty, price: fromCents(toCents(price)) });
  }
  // Duplicate minQty (only possible from data written outside validatePriceBreaks): keep the LOWEST
  // price so resolution is deterministic and never overcharges; the display table gets unique rows.
  const byQty = new Map<number, PriceBreak>();
  for (const t of out) {
    const cur = byQty.get(t.minQty);
    if (!cur || toCents(t.price) < toCents(cur.price)) byQty.set(t.minQty, t);
  }
  return [...byQty.values()].sort((a, b) => a.minQty - b.minQty).slice(0, MAX_PRICE_BREAKS_PER_PRODUCT);
}

export interface TierError {
  index: number;
  field: "minQty" | "price" | "tiers";
  message: string;
}

export type TierValidation = { ok: true; tiers: PriceBreak[] } | { ok: false; errors: TierError[] };

/**
 * Save-time validation (server authoritative). Rejects: too many tiers, non-integer / <2 / huge
 * minQty, duplicate or out-of-order minQty (overlap), price not a positive 2-dp number, price not
 * strictly below the base price, and non-monotonic prices (a larger quantity must never cost more
 * per unit than a smaller one - strictly decreasing). Input order must already be ascending.
 */
export function validatePriceBreaks(input: unknown, basePrice: number): TierValidation {
  if (input === null || input === undefined) return { ok: true, tiers: [] };
  if (!Array.isArray(input)) return { ok: false, errors: [{ index: 0, field: "tiers", message: "Tiers must be a list." }] };
  if (input.length > MAX_PRICE_BREAKS_PER_PRODUCT) {
    return { ok: false, errors: [{ index: input.length - 1, field: "tiers", message: `A product can have at most ${MAX_PRICE_BREAKS_PER_PRODUCT} price tiers.` }] };
  }
  const errors: TierError[] = [];
  const tiers: PriceBreak[] = [];
  const baseCents = toCents(basePrice);
  input.forEach((row, index) => {
    const r = (row ?? {}) as { minQty?: unknown; price?: unknown };
    const minQty = typeof r.minQty === "number" ? r.minQty : NaN;
    const price = typeof r.price === "number" ? r.price : NaN;
    let bad = false;
    if (!Number.isInteger(minQty) || minQty < 2 || minQty > MAX_TIER_START_QTY) {
      errors.push({ index, field: "minQty", message: `Minimum quantity must be a whole number from 2 to ${MAX_TIER_START_QTY} (the most one cart line can hold).` });
      bad = true;
    }
    if (!Number.isFinite(price) || price <= 0 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
      errors.push({ index, field: "price", message: "Price must be a positive amount with at most 2 decimals." });
      bad = true;
    } else if (toCents(price) >= baseCents) {
      errors.push({ index, field: "price", message: "Tier price must be lower than the product price." });
      bad = true;
    }
    if (bad) return;
    const prev = tiers[tiers.length - 1];
    if (prev) {
      if (minQty === prev.minQty) {
        errors.push({ index, field: "minQty", message: "Another tier already uses this minimum quantity." });
        return;
      }
      if (minQty < prev.minQty) {
        errors.push({ index, field: "minQty", message: "Tiers must be in ascending minimum-quantity order." });
        return;
      }
      if (toCents(price) >= toCents(prev.price)) {
        errors.push({ index, field: "price", message: "A larger quantity must have a lower unit price than the previous tier." });
        return;
      }
    }
    tiers.push({ minQty, price: fromCents(toCents(price)) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, tiers };
}

/** Editor helper: percent-off -> absolute price, one rounding (half-up on cents, never below 1 cent). */
export function percentToTierPrice(basePrice: number, percentOff: number): number {
  const cents = Math.round((toCents(basePrice) * (100 - percentOff)) / 100);
  return fromCents(Math.max(1, cents));
}

/**
 * Unit price in cents for `quantity`: the HIGHEST tier whose minQty <= quantity, else base.
 * Tiers are re-sorted/cleaned defensively; tier prices >= base are ignored (never a markup).
 */
export function resolveUnitPriceCents(basePrice: number, breaks: unknown, quantity: number, volumePricingEnabled = true): number {
  const baseCents = toCents(basePrice);
  if (!volumePricingEnabled || !Number.isInteger(quantity) || quantity < 1) return baseCents;
  let best = baseCents;
  let bestMin = 0;
  for (const t of parsePriceBreaks(breaks)) {
    const c = toCents(t.price);
    if (quantity >= t.minQty && t.minQty > bestMin && c < baseCents) {
      best = c;
      bestMin = t.minQty;
    }
  }
  return best;
}

/** Spec signature (major units). */
export function resolveUnitPrice(product: { price: number; priceBreaks?: unknown }, quantity: number, volumePricingEnabled = true): number {
  return fromCents(resolveUnitPriceCents(product.price, product.priceBreaks, quantity, volumePricingEnabled));
}

/** Volume unit price only when a tier actually beats list; otherwise null (feeds applyDiscountToLineItems). */
export function volumeUnitPriceOrNull(basePrice: number, breaks: unknown, quantity: number, volumePricingEnabled = true): number | null {
  const c = resolveUnitPriceCents(basePrice, breaks, quantity, volumePricingEnabled);
  return c < toCents(basePrice) ? fromCents(c) : null;
}

export interface DiscountLike {
  type: "percentage" | "fixed";
  value: number;
}

/** Discounted unit price (cents-exact). Fixed amounts are treated as a per-unit reduction here;
 *  the checkout path (lib/discounts/apply.ts) allocates fixed coupons as a cart-level pool. */
export function resolveDiscountedUnitPrice(basePrice: number, discount: DiscountLike): number {
  const base = toCents(basePrice);
  const cents = discount.type === "percentage" ? Math.round((base * (100 - discount.value)) / 100) : base - toCents(discount.value);
  return fromCents(Math.max(0, cents));
}

/** Mutually exclusive: the lower unit price wins; an exact tie is "volume" (never `<=`). */
export function resolveLineItemPrice(
  product: { price: number; priceBreaks?: unknown },
  quantity: number,
  discount: DiscountLike | null,
  volumePricingEnabled = true
): { unitPrice: number; source: "base" | "volume" | "discount" } {
  const volumeCents = resolveUnitPriceCents(product.price, product.priceBreaks, quantity, volumePricingEnabled);
  const baseCents = toCents(product.price);
  const discountCents = discount ? toCents(resolveDiscountedUnitPrice(product.price, discount)) : null;
  if (discountCents !== null && discountCents < volumeCents) return { unitPrice: fromCents(discountCents), source: "discount" };
  if (volumeCents < baseCents) return { unitPrice: fromCents(volumeCents), source: "volume" };
  return { unitPrice: fromCents(baseCents), source: "base" };
}

/** "Save N%" - floors to a whole percent (never overstates). 0 when no saving. */
export function savingsPercent(basePrice: number, tierPrice: number): number {
  const b = toCents(basePrice);
  const t = toCents(tierPrice);
  if (b <= 0 || t >= b) return 0;
  return Math.floor(((b - t) * 100) / b);
}

/** Nudge for the next unreached tier: { remaining, minQty, price } or null. */
/** F-2148: the tiers a buyer can actually reach with `stock` units on hand (a tier needing more units than that is never shown or nudged to). */
export function tiersReachableWithStock<T extends { minQty: number }>(tiers: T[], stock: number): T[] {
  return tiers.filter((t) => t.minQty <= stock);
}

export function nextTierNudge(breaks: unknown, quantity: number, withinUnits = 5): { remaining: number; minQty: number; price: number } | null {
  const next = parsePriceBreaks(breaks).find((t) => t.minQty > quantity);
  if (!next) return null;
  const remaining = next.minQty - quantity;
  return remaining <= withinUnits ? { remaining, minQty: next.minQty, price: next.price } : null;
}

export interface GroupOrderMember {
  name: string;
  quantity: number;
  /** Optional cart line this member entry belongs to (for stale-item reconciliation). */
  productId?: string;
}

/** Informational-only breakdown: sanitised, bounded, never authoritative. null when empty/invalid. */
export function sanitizeGroupOrderMembers(raw: unknown): GroupOrderMember[] | null {
  if (!Array.isArray(raw)) return null;
  const out: GroupOrderMember[] = [];
  for (const m of raw.slice(0, MAX_GROUP_ORDER_MEMBERS)) {
    if (!m || typeof m !== "object") continue;
    const name = typeof (m as { name?: unknown }).name === "string" ? (m as { name: string }).name.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80) : "";
    const quantity = Number((m as { quantity?: unknown }).quantity);
    if (!name || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_TIER_MIN_QTY) continue;
    const pid = (m as { productId?: unknown }).productId;
    out.push(typeof pid === "string" && pid.length > 0 && pid.length <= 64 ? { name, quantity, productId: pid } : { name, quantity });
  }
  return out.length ? out : null;
}

/** Single source of the plan-gate wording (spec text says "Business" in places; the shipped gate is Standard+). */
export const VOLUME_PRICING_MIN_PLAN = "standard" as const;
export const VOLUME_PRICING_PLAN_COPY = "Volume pricing is available on the Standard plan and above.";

/** Drop tiers at/above a (new) list price. Returns kept tiers and how many were dropped. */
export function pruneTiersForBasePrice(raw: unknown, basePrice: number): { kept: PriceBreak[]; dropped: number } {
  const all = parsePriceBreaks(raw);
  const base = toCents(basePrice);
  const kept = all.filter((t) => toCents(t.price) < base);
  return { kept, dropped: all.length - kept.length };
}

export interface CartDisplayLine {
  productId: string;
  price: number;
  quantity: number;
  priceBreaks?: unknown;
}
export interface CartDisplayResult {
  unitPrice: number;
  source: "base" | "volume" | "discount";
  /** Resolution note, only when both a volume tier and the discount apply to the line. */
  note: string | null;
}

/** Display-only cart resolution (server pricing stays authoritative). Same resolver as checkout. */
export function resolveCartLineDisplay(line: CartDisplayLine, discount: DiscountLike | null, volumePricingEnabled: boolean): CartDisplayResult {
  const r = resolveLineItemPrice(line, line.quantity, discount, volumePricingEnabled);
  const vol = resolveUnitPriceCents(line.price, line.priceBreaks, line.quantity, volumePricingEnabled) < toCents(line.price);
  let note: string | null = null;
  if (discount && vol) {
    note = r.source === "volume" ? "Volume pricing applied (better than your discount code for this item)" : r.source === "discount" ? "Discount code applied (better than volume pricing for this item)" : null;
  }
  return { unitPrice: r.unitPrice, source: r.source, note };
}

export interface ReconcilableMember {
  name: string;
  quantity: number;
  productId?: string;
}

/** Remove group members whose cart line no longer exists (stale-item pass). */
export function reconcileGroupMembers<T extends { productId?: string }>(members: T[], liveProductIds: string[]): { kept: T[]; removed: T[] } {
  const live = new Set(liveProductIds);
  const kept: T[] = [];
  const removed: T[] = [];
  for (const m of members) (m.productId && !live.has(m.productId) ? removed : kept).push(m);
  return { kept, removed };
}

/** Client-side validation of the member form; returns per-row messages. */
export function validateMemberRows(rows: { name: string; quantity: string }[]): (string | null)[] {
  return rows.map((r) => {
    if (!r.name.trim()) return "Enter a member name.";
    const q = Number(r.quantity);
    if (!Number.isInteger(q) || q < 1 || q > MAX_TIER_MIN_QTY) return "Quantity must be a whole number of 1 or more.";
    return null;
  });
}

/** The unit price actually charged for a cart line: the volume tier only when it won the line, else list. */
export function chargedUnitPrice(appliedReduction: "coupon" | "volume" | "none", listPrice: number, volumeUnitPrice: number | null): number {
  return appliedReduction === "volume" && volumeUnitPrice !== null ? volumeUnitPrice : listPrice;
}

export interface VolumeResolution {
  unitCents: number;
  /** minQty of the applied tier, null when list price applies. */
  tierMinQty: number | null;
  /** Exact-cents line total (unitCents x quantity). */
  lineCents: number;
  /** Explanation, e.g. "Volume price applied: 10+ units at 8.50 each". Null at list price. */
  note: string | null;
}

/** Which tier applies at `quantity` and the exact minor-unit line total. `fmt` formats major units. */
export function describeVolumeResolution(
  basePrice: number,
  breaks: unknown,
  quantity: number,
  fmt: (major: number) => string = (n) => n.toFixed(2),
  volumePricingEnabled = true
): VolumeResolution {
  const baseCents = toCents(basePrice);
  const unitCents = resolveUnitPriceCents(basePrice, breaks, quantity, volumePricingEnabled);
  const qty = Number.isInteger(quantity) && quantity >= 1 ? quantity : 1;
  const applied = unitCents < baseCents ? parsePriceBreaks(breaks).filter((t) => toCents(t.price) === unitCents && t.minQty <= qty).sort((a, b) => b.minQty - a.minQty)[0] : undefined;
  return {
    unitCents,
    tierMinQty: applied?.minQty ?? null,
    lineCents: unitCents * qty,
    note: applied ? `Volume price applied: ${applied.minQty}+ units at ${fmt(fromCents(unitCents))} each (list price ${fmt(basePrice)})` : null,
  };
}
