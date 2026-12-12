import type { ValidatedDiscount } from "./validate";

// ============================================================================================
// Module 6.6 (SRS 3.5.4) — coupon application math, built NOW with the volume-pricing stacking
// rule in place so Module 12.4 (Group/Volume Pricing) plugs in without retrofitting checkout math.
//
// RULE: per line item, a discount code and a volume-pricing price break are MUTUALLY EXCLUSIVE —
// whichever yields the lower line total applies; they are never compounded. A line with no volume
// break (volumeUnitPrice null/undefined, i.e. every line until Module 12.4 exists) simply gets the
// coupon if it is in scope.
//
// Module 12.4 contract: pass the list price as `unitPrice` and the volume-break price as
// `volumeUnitPrice`. Do NOT pass an already volume-reduced `unitPrice` — that would compound.
// Pure function, no I/O: the caller (checkout) owns persistence and calls redeemDiscountCode only
// if `couponApplied` is true for at least one line.
// ============================================================================================

export interface PricingLineItem {
  productId: string;
  categoryId: string;
  unitPrice: number; // list price
  quantity: number;
  /** Module 12.4: the volume-break unit price for this quantity, if one applies. */
  volumeUnitPrice?: number | null;
  /** Bundle line (Module 12.3): productId carries the bundleId, unitPrice the Bundle.price. Only a
   *  store-wide code reaches it; a product/category-scoped code never discounts a bundle. */
  isBundle?: boolean;
}

export interface PricedLineItem {
  productId: string;
  isBundle?: boolean;
  quantity: number;
  listTotal: number;
  finalTotal: number;
  appliedReduction: "coupon" | "volume" | "none";
  /** Amount the coupon took off THIS line (0 when volume pricing won or the line is out of scope). */
  couponAmount: number;
}

export interface PricingResult {
  lines: PricedLineItem[];
  listSubtotal: number;
  finalSubtotal: number;
  couponDiscountTotal: number;
  /** True when the coupon actually reduced at least one line — only then should it be redeemed. */
  couponApplied: boolean;
  /** True when a volume break beat the coupon on at least one in-scope line — drives the SRS's
   *  "A better price was automatically applied" checkout notice. */
  volumeSupersededCoupon: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function isLineInDiscountScope(discount: Pick<ValidatedDiscount, "scope" | "scopeIds">, line: Pick<PricingLineItem, "productId" | "categoryId"> & { isBundle?: boolean }): boolean {
  if (discount.scope === "store_wide") return true;
  if (line.isBundle) return false;
  if (discount.scope === "products") return discount.scopeIds.includes(line.productId);
  return discount.scopeIds.includes(line.categoryId);
}

/** Sum of the in-scope lines at their volume-resolved unit prices (cents-exact). */
export function eligibleSubtotal(
  discount: Pick<ValidatedDiscount, "scope" | "scopeIds">,
  lines: { productId: string; categoryId: string; price: number; quantity: number; volumeUnitPrice?: number | null }[]
): number {
  const cents = lines.filter((l) => isLineInDiscountScope(discount, l)).reduce((sum, l) => sum + Math.round((l.volumeUnitPrice ?? l.price) * 100) * l.quantity, 0);
  return cents / 100;
}

/** Largest-remainder split of `pool` minor units across `weights` — the parts always sum to `pool`. */
function allocateLargestRemainder(pool: number, weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (pool <= 0 || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (pool * w) / total);
  const parts = exact.map((e) => Math.floor(e));
  let left = pool - parts.reduce((s, p) => s + p, 0);
  const order = exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((x, y) => y.frac - x.frac || x.i - y.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k].i] += 1;
  return parts;
}

export function applyDiscountToLineItems(
  discount: Pick<ValidatedDiscount, "type" | "value" | "scope" | "scopeIds"> | null,
  items: PricingLineItem[]
): PricingResult {
  // All allocation happens in integer minor units (cents) so a fixed coupon's per-line shares sum
  // to exactly its (capped) face value.
  const listCents = items.map((i) => Math.round(round2(i.unitPrice * i.quantity) * 100));
  const volumeCents = items.map((i) =>
    i.volumeUnitPrice !== null && i.volumeUnitPrice !== undefined ? Math.round(round2(i.volumeUnitPrice * i.quantity) * 100) : null
  );
  const inScope = items.map((i) => (discount ? isLineInDiscountScope(discount, i) : false));

  // couponOff[idx] = cents the coupon takes off line idx if it wins there (0 = not applicable).
  const couponOff: number[] = items.map(() => 0);
  if (discount && discount.type === "percentage") {
    // One rounding on the eligible total, split across lines by largest remainder, so the per-line
    // shares always sum to exactly the rounded total.
    const idxs = items.map((_, idx) => idx).filter((idx) => inScope[idx] && listCents[idx] > 0);
    // PAY-10: sum the integer products first and divide ONCE; summing (cents*pct/100) per line accumulated float error (317374.49999999994) and rounded a half-cent DOWN.
    const bp = Math.round(discount.value * 100); // percentage in basis points: integer math even for 7.1% / 12.5%
    const exactTotal = idxs.reduce((s, idx) => s + listCents[idx] * bp, 0) / 10000;
    const alloc = allocateLargestRemainder(Math.round(exactTotal), idxs.map((idx) => listCents[idx]));
    idxs.forEach((idx, k) => (couponOff[idx] = Math.min(alloc[k], listCents[idx])));
  } else if (discount) {
    // Fixed coupon: the pool is computed over the lines where the coupon actually beats volume
    // pricing. Lines where it loses are dropped and the pool re-spread over the rest (repeat until
    // stable; dropping a line only grows the others' shares, so remaining winners stay winners).
    const valueCents = Math.round(discount.value * 100);
    let candidates = items.map((_, idx) => idx).filter((idx) => inScope[idx] && listCents[idx] > 0);
    while (candidates.length > 0) {
      const eligible = candidates.reduce((s, idx) => s + listCents[idx], 0);
      const alloc = allocateLargestRemainder(Math.min(valueCents, eligible), candidates.map((idx) => listCents[idx]));
      const keep = candidates.filter((idx, k) => {
        const vc = volumeCents[idx];
        return vc === null || listCents[idx] - alloc[k] < vc;
      });
      if (keep.length === candidates.length) {
        candidates.forEach((idx, k) => (couponOff[idx] = alloc[k]));
        break;
      }
      candidates = keep;
    }
  }

  let volumeSupersededCoupon = false;
  const lines: PricedLineItem[] = items.map((item, idx) => {
    const listTotal = listCents[idx] / 100;
    const couponTotalCents = inScope[idx] ? Math.max(0, listCents[idx] - couponOff[idx]) : null;
    const volumeTotalCents = volumeCents[idx];

    // Mutually exclusive: pick the single best reduction, never both.
    if (couponTotalCents !== null && (volumeTotalCents === null || couponTotalCents < volumeTotalCents) && couponTotalCents < listCents[idx]) {
      return { productId: item.productId, isBundle: item.isBundle, quantity: item.quantity, listTotal, finalTotal: couponTotalCents / 100, appliedReduction: "coupon", couponAmount: (listCents[idx] - couponTotalCents) / 100 };
    }
    if (volumeTotalCents !== null && volumeTotalCents < listCents[idx]) {
      if (couponTotalCents !== null) volumeSupersededCoupon = true;
      return { productId: item.productId, isBundle: item.isBundle, quantity: item.quantity, listTotal, finalTotal: volumeTotalCents / 100, appliedReduction: "volume", couponAmount: 0 };
    }
    return { productId: item.productId, isBundle: item.isBundle, quantity: item.quantity, listTotal, finalTotal: listTotal, appliedReduction: "none", couponAmount: 0 };
  });

  const listSubtotal = round2(listCents.reduce((s, t) => s + t, 0) / 100);
  const finalSubtotal = round2(lines.reduce((s, l) => s + l.finalTotal, 0));
  const couponDiscountTotal = round2(lines.reduce((s, l) => s + l.couponAmount, 0));
  return {
    lines,
    listSubtotal,
    finalSubtotal,
    couponDiscountTotal,
    couponApplied: couponDiscountTotal > 0,
    volumeSupersededCoupon,
  };
}
