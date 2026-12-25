// COMMERCE batch 3: discount totals and bundle price math reconcile with an independent calculation.
// Run: npx tsx tests/dashboard/dashboard-commerce-batch3.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { discountOffMinor, previewDiscount } from "../../lib/discounts/preview";
import { applyDiscountToLineItems } from "../../lib/discounts/apply";
import { allocateBundleUnitPrices, bundleSavings } from "../../lib/bundles/shared";

// Independent calc: BigInt, no floats. value is given as basis points / minor units.
function pctOff(baseMinor: number, bp: number): number {
  const num = BigInt(baseMinor) * BigInt(bp);
  const q = num / 10000n;
  const r = num % 10000n;
  return Number(r * 2n >= 10000n ? q + 1n : q);
}

describe("discount preview vs checkout math", () => {
  const pcts = [5, 10, 12.5, 12.35, 33.33, 7.77, 100, 0.01];
  const bases = [1, 99, 1000, 1999, 5997, 10050, 123457];
  it("percentage preview equals the independent BigInt calc", () => {
    for (const p of pcts) for (const b of bases) assert.equal(discountOffMinor("percentage", p, b, "USD"), pctOff(b, Math.round(p * 100)), `${p}% of ${b}`);
  });
  it("percentage preview equals applyDiscountToLineItems on a single line", () => {
    for (const p of pcts)
      for (const b of bases) {
        const r = applyDiscountToLineItems({ type: "percentage", value: p, scope: "store_wide", scopeIds: [] }, [{ productId: "a", categoryId: "c", unitPrice: b / 100, quantity: 1 }]);
        assert.equal(Math.round(r.couponDiscountTotal * 100), discountOffMinor("percentage", p, b, "USD"), `${p}% of ${b}`);
      }
  });
  it("fixed amount is capped at the order and matches checkout", () => {
    for (const [v, b] of [[5, 1999], [5, 300], [0.01, 100], [19.99, 1999], [20, 1999]] as const) {
      const r = applyDiscountToLineItems({ type: "fixed", value: v, scope: "store_wide", scopeIds: [] }, [{ productId: "a", categoryId: "c", unitPrice: b / 100, quantity: 1 }]);
      assert.equal(Math.round(r.couponDiscountTotal * 100), discountOffMinor("fixed", v, b, "USD"));
      assert.equal(discountOffMinor("fixed", v, b, "USD"), Math.min(b, Math.round(v * 100)));
    }
  });
  it("multi-line percentage totals sum exactly (largest remainder)", () => {
    const items = [
      { productId: "a", categoryId: "c", unitPrice: 19.99, quantity: 3 },
      { productId: "b", categoryId: "c", unitPrice: 0.99, quantity: 7 },
      { productId: "d", categoryId: "c", unitPrice: 4.35, quantity: 2 },
    ];
    const r = applyDiscountToLineItems({ type: "percentage", value: 12.5, scope: "store_wide", scopeIds: [] }, items);
    const baseMinor = 1999 * 3 + 99 * 7 + 435 * 2;
    assert.equal(Math.round(r.couponDiscountTotal * 100), pctOff(baseMinor, 1250));
    assert.equal(Math.round((r.listSubtotal - r.couponDiscountTotal) * 100), Math.round(r.finalSubtotal * 100));
    assert.equal(r.lines.reduce((s, l) => s + Math.round(l.couponAmount * 100), 0), Math.round(r.couponDiscountTotal * 100));
  });
  it("minimum order value gates the preview", () => {
    const p = previewDiscount("percentage", 10, 4000, "USD", 5000);
    assert.equal(p.meetsMinimum, false);
    assert.equal(p.offMinor, 0);
    assert.equal(p.totalMinor, 4000);
    const q = previewDiscount("percentage", 10, 5000, "USD", 5000);
    assert.equal(q.offMinor, 500);
    assert.equal(q.totalMinor, 4500);
  });
  it("zero-decimal currency keeps whole units", () => {
    assert.equal(discountOffMinor("fixed", 500, 3000, "JPY"), 500);
    assert.equal(discountOffMinor("percentage", 10, 3000, "JPY"), 300);
  });
  it("garbage input is zero, never NaN", () => {
    assert.equal(discountOffMinor("percentage", Number.NaN, 1000, "USD"), 0);
    assert.equal(discountOffMinor("fixed", -5, 1000, "USD"), 0);
    assert.equal(discountOffMinor("percentage", 150, 1000, "USD"), 1000);
  });
});

describe("bundle price math", () => {
  const items = [
    { productId: "a", price: 19.99, quantity: 3 },
    { productId: "b", price: 0.99, quantity: 7 },
    { productId: "c", price: 4.35, quantity: 2 },
  ];
  const indep = 1999 * 3 + 99 * 7 + 435 * 2; // 5997 + 693 + 870 = 7560
  it("individual total / savings equal the independent integer calc", () => {
    for (const bundle of [49.99, 75.6, 20, 0.01, 80]) {
      const s = bundleSavings(items, bundle);
      const bm = Math.round(bundle * 100);
      assert.equal(Math.round(s.individualTotal * 100), indep);
      assert.equal(Math.round(s.savings * 100), indep - bm);
      assert.equal(s.exceedsTotal, bm > indep);
      assert.equal(s.savingsPercent, Math.floor(((indep - bm) * 100) / indep));
    }
  });
  it("allocated unit prices sum to the bundle price exactly", () => {
    for (const bundle of [49.99, 75.6, 20.01, 33.33]) {
      const m = allocateBundleUnitPrices(bundle, items);
      const sum = items.reduce((s, i) => s + (m.get(i.productId) ?? 0) * i.quantity, 0);
      assert.equal(Math.round(sum * 100), Math.round(bundle * 100), `bundle ${bundle}`);
    }
  });
});
