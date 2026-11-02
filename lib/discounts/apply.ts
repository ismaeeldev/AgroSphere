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
}

export interface PricedLineItem {
  productId: string;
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

export function isLineInDiscountScope(discount: Pick<ValidatedDiscount, "scope" | "scopeIds">, line: Pick<PricingLineItem, "productId" | "categoryId">): boolean {
  if (discount.scope === "store_wide") return true;
  if (discount.scope === "products") return discount.scopeIds.includes(line.productId);
  return discount.scopeIds.includes(line.categoryId);
}

export function applyDiscountToLineItems(
  discount: Pick<ValidatedDiscount, "type" | "value" | "scope" | "scopeIds"> | null,
  items: PricingLineItem[]
): PricingResult {
  const listTotals = items.map((i) => round2(i.unitPrice * i.quantity));
  const inScope = items.map((i) => (discount ? isLineInDiscountScope(discount, i) : false));
  const eligibleListSubtotal = listTotals.reduce((s, t, idx) => (inScope[idx] ? s + t : s), 0);

  // A fixed-amount coupon applies to the in-scope portion of the cart (capped at it) and is
  // allocated across in-scope lines proportionally to their list totals, so the per-line
  // coupon-vs-volume comparison is well-defined for fixed coupons too.
  const fixedPool = discount && discount.type === "fixed" ? Math.min(discount.value, eligibleListSubtotal) : 0;

  let volumeSupersededCoupon = false;
  const lines: PricedLineItem[] = items.map((item, idx) => {
    const listTotal = listTotals[idx];
    let couponTotal: number | null = null;
    if (discount && inScope[idx]) {
      const off =
        discount.type === "percentage"
          ? listTotal * (discount.value / 100)
          : eligibleListSubtotal > 0
            ? fixedPool * (listTotal / eligibleListSubtotal)
            : 0;
      couponTotal = round2(Math.max(0, listTotal - off));
    }
    const volumeTotal =
      item.volumeUnitPrice !== null && item.volumeUnitPrice !== undefined
        ? round2(item.volumeUnitPrice * item.quantity)
        : null;

    // Mutually exclusive: pick the single best reduction, never both.
    if (couponTotal !== null && (volumeTotal === null || couponTotal < volumeTotal) && couponTotal < listTotal) {
      return { productId: item.productId, quantity: item.quantity, listTotal, finalTotal: couponTotal, appliedReduction: "coupon", couponAmount: round2(listTotal - couponTotal) };
    }
    if (volumeTotal !== null && volumeTotal < listTotal) {
      if (couponTotal !== null) volumeSupersededCoupon = true;
      return { productId: item.productId, quantity: item.quantity, listTotal, finalTotal: volumeTotal, appliedReduction: "volume", couponAmount: 0 };
    }
    return { productId: item.productId, quantity: item.quantity, listTotal, finalTotal: listTotal, appliedReduction: "none", couponAmount: 0 };
  });

  const listSubtotal = round2(listTotals.reduce((s, t) => s + t, 0));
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
