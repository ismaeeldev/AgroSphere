// Order money shown in the dashboard is derived from integer minor units (no float drift).
// Run: npx tsx tests/dashboard/dashboard-orders-money.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatMoney, formatMinor, lineTotalMinor, orderMoneyMinor, refundableMinor, sumMinor, toMinor, fromMinor } from "../../lib/orders/money";
import { canonicalQuery } from "../../components/dashboard/lists/SavedViews";

describe("minor-unit helpers", () => {
  it("float multiply drift is avoided", () => {
    assert.notEqual(1.1 * 3, 3.3); // the float drift being prevented
    assert.equal(lineTotalMinor(1.1, 3, "USD"), 330);
    assert.equal(lineTotalMinor(19.99, 3, "USD"), 5997);
    assert.equal(formatMinor(5997, "USD"), "$59.97");
  });
  it("0.1 + 0.2 style sums are exact", () => {
    assert.equal(sumMinor([0.1, 0.2], "USD"), 30);
    assert.equal(sumMinor([10.1, 20.2, 30.3], "USD"), 6060);
  });
  it("zero-decimal currencies keep whole units", () => {
    assert.equal(toMinor(1500, "JPY"), 1500);
    assert.equal(fromMinor(1500, "JPY"), 1500);
    assert.equal(lineTotalMinor(250, 4, "JPY"), 1000);
  });
  it("formatMoney equals formatMinor(toMinor(x))", () => {
    for (const x of [0, 0.01, 8, 91, 3628.79, 1234567.89]) assert.equal(formatMoney(x, "USD"), formatMinor(toMinor(x, "USD"), "USD"));
  });
  it("non-finite input renders as zero, never NaN", () => {
    assert.equal(toMinor(Number.NaN, "USD"), 0);
    assert.match(formatMoney(Number.NaN, "USD"), /0\.00/);
  });
});

describe("order totals and refunds reconcile in minor units", () => {
  const base = { currency: "USD", refundedAmount: 0 };
  it("subtotal - discount + tax = total (the demo discount order)", () => {
    const m = orderMoneyMinor({ ...base, subtotal: 10, discountAmount: 2, tax: 0, total: 8, lines: [{ price: 10, quantity: 1 }] });
    assert.equal(m.linesMinor, m.subtotalMinor);
    assert.equal(m.expectedTotalMinor, 800);
    assert.equal(m.consistent, true);
  });
  it("multi-line order with awkward decimals", () => {
    const lines = [{ price: 19.99, quantity: 3 }, { price: 0.1, quantity: 7 }, { price: 4.35, quantity: 2 }];
    const subtotal = 69.37; // 59.97 + 0.70 + 8.70
    const m = orderMoneyMinor({ ...base, subtotal, tax: 5.55, total: 74.92, lines });
    assert.equal(m.linesMinor, 6937);
    assert.equal(m.linesMinor, m.subtotalMinor);
    assert.equal(m.consistent, true);
  });
  it("detects a disagreement instead of hiding it", () => {
    assert.equal(orderMoneyMinor({ ...base, subtotal: 10, tax: 0, total: 8, lines: [{ price: 10, quantity: 1 }] }).consistent, false);
  });
  it("refund remaining and net-to-you are integer differences", () => {
    assert.equal(refundableMinor(8, 0, "USD"), 800);
    assert.equal(refundableMinor(100.1, 33.3, "USD"), 6680); // float: 66.80000000000001
    assert.equal(refundableMinor(10, 12, "USD"), 0);
    const m = orderMoneyMinor({ currency: "USD", subtotal: 10, tax: 0, total: 8, refundedAmount: 3.1, stripeFee: 0.04, lines: [{ price: 10, quantity: 1 }], discountAmount: 2 });
    assert.equal(m.remainingMinor, 490);
    assert.equal(m.netToYouMinor, 796);
    assert.equal(m.refundedMinor + m.remainingMinor, m.totalMinor);
  });
});

describe("saved view query canonicalisation", () => {
  it("ignores page and key order", () => {
    assert.equal(canonicalQuery("status=shipped&page=3&sort=total"), canonicalQuery("sort=total&status=shipped"));
    assert.equal(canonicalQuery("page=2"), "");
  });
});
