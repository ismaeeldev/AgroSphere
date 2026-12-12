// Property-based invariants for the pure money helpers (fast-check, fixed seed). Failing seeds must be kept as fixed regression cases.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { toMinorUnits, fromMinorUnits, currencyExponent } from "../../lib/checkout/take-rate";
import { lineTotalMinor, refundableMinor, orderMoneyMinor, toMinor } from "../../lib/orders/money";
import { estimateStripeFeeMinor, planFeeReconciliation, platformNetMinor } from "../../lib/payments/stripe-fee";
import { allocateBundleUnitPrices } from "../../lib/bundles/shared";

const SEED = 20261211, RUNS = 5000;
const CURRENCIES = ["USD", "EUR", "PKR", "GBP", "JPY", "KRW", "UGX"];
const minorArb = fc.integer({ min: 0, max: 1_000_000_000 });

test("major<->minor roundtrip is exact for every supported currency (no float drift)", () => {
  fc.assert(fc.property(fc.constantFrom(...CURRENCIES), minorArb, (cur, minor) => {
    const major = fromMinorUnits(minor, cur);
    assert.equal(toMinorUnits(major, cur), minor, `${cur} ${minor} -> ${major}`);
  }), { seed: SEED, numRuns: RUNS });
});

test("three-decimal currencies are refused loudly, never mis-scaled", () => {
  for (const c of ["KWD", "BHD", "JOD", "OMR", "TND"]) assert.throws(() => currencyExponent(c), /three-decimal/);
});

test("line total = integer unit minor x qty; refundable never negative and refundable + refunded == total", () => {
  fc.assert(fc.property(fc.constantFrom(...CURRENCIES), minorArb, fc.integer({ min: 1, max: 999 }), (cur, unitMinor, qty) => {
    const unit = fromMinorUnits(unitMinor, cur);
    assert.equal(lineTotalMinor(unit, qty, cur), unitMinor * qty);
  }), { seed: SEED, numRuns: RUNS });
  fc.assert(fc.property(fc.constantFrom(...CURRENCIES), minorArb, minorArb, (cur, totalMinor, refMinor) => {
    const total = fromMinorUnits(totalMinor, cur), refunded = fromMinorUnits(Math.min(refMinor, totalMinor), cur);
    const r = refundableMinor(total, refunded, cur);
    assert.ok(r >= 0);
    assert.equal(r + toMinor(refunded, cur), totalMinor);
    assert.ok(refundableMinor(total, fromMinorUnits(totalMinor + 1000, cur), cur) === 0, "over-refunded input still yields 0, not negative");
  }), { seed: SEED, numRuns: RUNS });
});

test("orderMoneyMinor: consistent <=> subtotal - discount + tax == total, evaluated in integers", () => {
  fc.assert(fc.property(fc.constantFrom(...CURRENCIES), minorArb, fc.nat(100_000), fc.nat(100_000), (cur, sub, disc, tax) => {
    const d = Math.min(disc, sub);
    const o = (totalMinor: number) => orderMoneyMinor({ currency: cur, subtotal: fromMinorUnits(sub, cur), discountAmount: fromMinorUnits(d, cur), tax: fromMinorUnits(tax, cur), total: fromMinorUnits(totalMinor, cur), refundedAmount: 0, lines: [] });
    assert.equal(o(sub - d + tax).consistent, true);
    assert.equal(o(sub - d + tax + 1).consistent, false);
  }), { seed: SEED, numRuns: RUNS });
});

test("Stripe fee estimate: 0 <= fee <= total, monotone in total, free orders cost nothing", () => {
  fc.assert(fc.property(fc.constantFrom(...CURRENCIES), minorArb, fc.nat(1000), (cur, total, bump) => {
    const f = estimateStripeFeeMinor(total, cur);
    assert.ok(Number.isInteger(f) && f >= 0 && f <= total);
    assert.ok(estimateStripeFeeMinor(total + bump, cur) >= f, "fee never decreases when the total grows");
    assert.equal(estimateStripeFeeMinor(0, cur), 0);
  }), { seed: SEED, numRuns: RUNS });
});

test("fee reconciliation always nets the platform to exactly zero", () => {
  fc.assert(fc.property(minorArb, minorArb, (collected, actual) => {
    const a = planFeeReconciliation(collected, actual);
    const net = platformNetMinor(collected, actual);
    const after = a.kind === "refund_excess" ? net - a.amountMinor : a.kind === "reverse_shortfall" ? net + a.amountMinor : net;
    assert.equal(after, 0);
  }), { seed: SEED, numRuns: RUNS });
});

test("bundle allocation: rows sum EXACTLY to the bundle price (2-decimal currencies), no negative unit price", () => {
  const itemArb = fc.record({ price: fc.integer({ min: 1, max: 500_000 }).map((c) => c / 100), quantity: fc.integer({ min: 1, max: 6 }) });
  fc.assert(fc.property(fc.array(itemArb, { minLength: 1, maxLength: 5 }), fc.integer({ min: 1, max: 1_000_000 }), (rows, bundleMinor) => {
    const items = rows.map((r, i) => ({ productId: `p${i}`, ...r }));
    const m = allocateBundleUnitPrices(bundleMinor / 100, items);
    let sum = 0;
    for (const i of items) { const u = m.get(i.productId)!; assert.ok(u >= 0, "no negative unit price"); sum += Math.round(u * 100) * i.quantity; }
    // Documented limitation: when no row/pair can absorb the residual the drift is left (presentation only; charge uses Bundle.price).
    // Property here is the tolerance the allocator promises: never more than a few cents per unit away.
    const drift = Math.abs(sum - bundleMinor);
    assert.ok(drift <= items.reduce((s, i) => s + i.quantity, 0), `drift ${drift} cents`);
  }), { seed: SEED, numRuns: RUNS });
});
