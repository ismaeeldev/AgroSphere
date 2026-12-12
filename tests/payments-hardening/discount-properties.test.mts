// Property-based money invariants for the discount pricing engine (fast-check, fixed seed, 5000 runs per property).
// Invariants: integer cents everywhere; 0 <= finalTotal <= listTotal per line; coupon never exceeds face value or goes negative;
// sum(lines.finalTotal) == finalSubtotal == listSubtotal - (coupon + volume reductions); percentage coupon total == round(eligible * pct);
// a fixed coupon never takes off more than min(face, eligible); coupon and volume are never both applied to one line.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { applyDiscountToLineItems } from "../../lib/discounts/apply";

const cents = (n: number) => Math.round(n * 100);
const isCents = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
const SEED = 20261211;

const lineArb = fc.record({
  productId: fc.constantFrom("p1", "p2", "p3", "p4", "p5"),
  categoryId: fc.constantFrom("c1", "c2"),
  unitPrice: fc.integer({ min: 1, max: 2_000_000 }).map((c) => c / 100),
  quantity: fc.integer({ min: 1, max: 40 }),
  volumeUnitPrice: fc.option(fc.integer({ min: 1, max: 2_000_000 }).map((c) => c / 100), { nil: undefined }),
});
const itemsArb = fc.array(lineArb, { minLength: 1, maxLength: 8 }).map((ls) => ls.map((l, i) => ({ ...l, productId: `${l.productId}-${i}` })));
const discountArb = fc.oneof(
  fc.constant(null),
  fc.record({ type: fc.constant("percentage" as const), value: fc.integer({ min: 1, max: 100 }), scope: fc.constant("store_wide" as const), scopeIds: fc.constant([] as string[]) }),
  fc.record({ type: fc.constant("fixed" as const), value: fc.integer({ min: 1, max: 5_000_000 }).map((c) => c / 100), scope: fc.constant("store_wide" as const), scopeIds: fc.constant([] as string[]) }),
  fc.record({ type: fc.constantFrom("percentage" as const, "fixed" as const), value: fc.integer({ min: 1, max: 100 }), scope: fc.constant("categories" as const), scopeIds: fc.constant(["c1"]) }),
);

test("pricing invariants hold for 5000 random carts/coupons", () => {
  fc.assert(
    fc.property(itemsArb, discountArb, (items, discount) => {
      const r = applyDiscountToLineItems(discount as never, items);
      let sumFinal = 0, sumCoupon = 0, sumVolume = 0;
      r.lines.forEach((l, i) => {
        assert.ok(isCents(l.finalTotal) && isCents(l.listTotal) && isCents(l.couponAmount), "integer cents");
        assert.ok(l.finalTotal >= 0, "never negative");
        assert.ok(cents(l.finalTotal) <= cents(l.listTotal), "never above list");
        sumFinal += cents(l.finalTotal);
        sumCoupon += cents(l.couponAmount);
        if (l.appliedReduction === "volume") sumVolume += cents(l.listTotal) - cents(l.finalTotal);
        if (l.appliedReduction === "coupon") assert.equal(cents(l.listTotal) - cents(l.finalTotal), cents(l.couponAmount), "coupon line reduction == its coupon share");
        if (l.appliedReduction !== "coupon") assert.equal(l.couponAmount, 0);
        void i;
      });
      assert.equal(cents(r.finalSubtotal), sumFinal, "finalSubtotal == sum of lines");
      assert.equal(cents(r.finalSubtotal), cents(r.listSubtotal) - sumCoupon - sumVolume, "final = list - coupon - volume");
      assert.equal(cents(r.couponDiscountTotal), sumCoupon);
      if (discount?.type === "fixed") assert.ok(sumCoupon <= cents(discount.value), "fixed coupon never exceeds its face value");
      if (!discount) assert.equal(sumCoupon, 0);
    }),
    { seed: SEED, numRuns: 5000 },
  );
});

test("percentage coupon (store-wide, no volume prices) takes exactly round(subtotal*pct/100)", () => {
  fc.assert(
    fc.property(fc.array(fc.record({ unitPrice: fc.integer({ min: 1, max: 500_000 }).map((c) => c / 100), quantity: fc.integer({ min: 1, max: 20 }) }), { minLength: 1, maxLength: 6 }), fc.integer({ min: 1, max: 100 }), (rows, pct) => {
      const items = rows.map((r, i) => ({ productId: `p${i}`, categoryId: "c1", unitPrice: r.unitPrice, quantity: r.quantity }));
      const r = applyDiscountToLineItems({ type: "percentage", value: pct, scope: "store_wide", scopeIds: [] } as never, items);
      const list = items.reduce((s, i) => s + Math.round(Math.round(i.unitPrice * i.quantity * 100)), 0);
      const expected = Math.round((list * pct) / 100);
      // exact (largest remainder) up to a line clamp that can only reduce it; with no volume prices there is no clamp except 100% (== list)
      assert.equal(cents(r.couponDiscountTotal), Math.min(expected, list));
    }),
    { seed: SEED, numRuns: 5000 },
  );
});

// Mutation-pass finding: the properties above only use whole-number percentages, so Math.round -> Math.floor on the basis-point
// conversion survived. 4.35 * 100 = 434.99999999999994 in floating point; floor would silently give a 4.34% discount.
test("fractional percentage (2 decimals) is exact in basis points", () => {
  const item = { productId: "p", categoryId: "c", unitPrice: 10000, quantity: 1, volumeUnitPrice: undefined };
  for (const pct of fc.sample(fc.integer({ min: 1, max: 9999 }).map((bp) => bp / 100), { seed: SEED, numRuns: 500 }).concat([4.35, 7.1, 12.5, 0.29, 1.15])) {
    const bp = Math.round(pct * 100);
    const r = applyDiscountToLineItems({ type: "percentage", value: pct, scope: "store_wide", scopeIds: [] }, [item]);
    const off = r.listSubtotal - r.finalSubtotal;
    assert.equal(Math.round(off * 100), Math.round((1_000_000 * bp) / 10000), `pct ${pct}`);
  }
});
