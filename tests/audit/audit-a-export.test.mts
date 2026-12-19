// audit-a: order CSV export accuracy and formula-injection guard (pure, no DB). Run: npx tsx --env-file=.env.local tests/audit/audit-a-export.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { orderCsvColumns } = await import("../../lib/orders/export-orders");
const { generateCsv } = await import("../../lib/csv");

const base = { id: "o1", createdAt: new Date("2026-03-01T10:00:00Z"), currency: "USD", subtotal: 100, discountAmount: 0, tax: 0, total: 100, refundedAmount: 0, applicationFeeAmount: 3.2, shippingAddress: {}, customer: { name: "n", email: "e@x.invalid" }, items: [] };
const cell = (row: Record<string, unknown>, header: string) => orderCsvColumns().find((c) => c.header === header)!.value({ ...base, ...row } as never);

describe("A-007 the CSV must not report a Stripe fee / net for orders nobody paid", () => {
  it("pending, payment_failed and never-paid cancelled orders carry the checkout ESTIMATE in applicationFeeAmount but nothing was charged", () => {
    for (const status of ["pending", "payment_failed"]) {
      assert.equal(cell({ status }, "stripe_fee"), "0.00", `${status} stripe_fee`);
      assert.equal(cell({ status }, "net_amount"), "0.00", `${status} net_amount`);
    }
    assert.equal(cell({ status: "cancelled", stripePaymentIntentId: null }, "stripe_fee"), "0.00");
    assert.equal(cell({ status: "cancelled", stripePaymentIntentId: null }, "net_amount"), "0.00");
  });
  it("paid orders keep fee and net = total - fee (also refunded / cancelled-after-payment, where Stripe keeps its fee)", () => {
    for (const status of ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered", "refunded", "disputed"]) {
      assert.equal(cell({ status }, "stripe_fee"), "3.20", status);
      assert.equal(cell({ status }, "net_amount"), "96.80", status);
    }
    assert.equal(cell({ status: "cancelled", stripePaymentIntentId: "pi_1" }, "stripe_fee"), "3.20");
  });
  it("manual / off-platform paid order (no PaymentIntent, fee 0) still nets to the full total", () => {
    assert.equal(cell({ status: "payment_confirmed", applicationFeeAmount: 0 }, "net_amount"), "100.00");
  });
});

describe("CSV formula injection", () => {
  it("customer-controlled text starting with = + - @ tab CR is neutralised; numbers and plain text are untouched", () => {
    const rows = [{ ...base, status: "delivered", customer: { name: "=HYPERLINK(\"http://evil\")", email: "+1@x.invalid" } }, { ...base, status: "delivered", customer: { name: "\t-2+3", email: "@SUM(1)" } }];
    const csv = generateCsv(rows as never, orderCsvColumns());
    for (const bad of ['"=HYPERLINK', ",+1@x", ",@SUM", "\t-2+3"]) assert.ok(!csv.includes(bad) || csv.includes("'" + bad.replace(/^[",]/, "")), `neutralised: ${bad}`);
    assert.match(csv, /'=HYPERLINK/);
    assert.match(csv, /'\+1@x\.invalid/);
    assert.match(csv, /'@SUM\(1\)/);
    assert.match(csv, /,100\.00,/);
  });
});
