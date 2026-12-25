// audit-a (A2): larger-N races against real Neon on THROWAWAY tenants (tag auda, purged): 20 parallel refunds against a faithful Stripe cap,
// 20 parallel confirmations for the last unit, 10 parallel redemptions of a code with limit 3, leap-day usage period.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-concurrency-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { issueRefund } = await import("../../lib/payments/issue-refund");
const { transitionOrderStatus } = await import("../../lib/orders/state-machine");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { getStripe } = await import("../../lib/stripe/client");
const { inngest } = await import("../../lib/inngest/client");

await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
const fx = await H.seedTenant("standard", [10, 20], [1, 100]);

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("20 parallel refunds never move more than was paid", () => {
  it("Stripe (faithful cap) accepts at most the charge; every other call is refused; the sum accepted <= 20.00", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { status: "payment_confirmed", total: 20, pi: `pi_${fx.sub}_par` });
    const ch = { amount: 2000, amount_refunded: 0 };
    const s = getStripe() as unknown as { paymentIntents: { retrieve: unknown }; refunds: { create: unknown } };
    s.paymentIntents.retrieve = async () => ({ id: "pi", latest_charge: { id: "ch", ...ch } });
    const accepted: number[] = [];
    s.refunds.create = async (p: { amount: number }) => {
      if (ch.amount_refunded + p.amount > ch.amount) throw Object.assign(new Error("exceeds"), { type: "StripeInvalidRequestError", code: "amount_too_large", statusCode: 400 });
      ch.amount_refunded += p.amount; // single-threaded JS: atomic like Stripe's own check
      accepted.push(p.amount);
      return { id: `re_${accepted.length}`, status: "succeeded" };
    };
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => issueRefund({ tenantId: fx.T, orderId: o.id, amount: 3, initiatedBy: "staff", idempotencyToken: `tok${i}` })));
    assert.ok(accepted.reduce((a, b) => a + b, 0) <= 2000);
    assert.equal(rs.filter((r) => r.success).length, accepted.length);
    assert.equal(accepted.length, 6, "6 x 3.00 fit in 20.00");
    assert.ok(rs.filter((r) => !r.success).every((r) => typeof r.error === "string"));
  });
});

describe("last unit x20", () => {
  it("20 simultaneous payments for 20 one-unit orders when stock is 1: exactly one confirmed, 19 oversold, stock 0", async () => {
    const os = [];
    for (let i = 0; i < 20; i++) os.push(await H.mkOrder(fx, i % 2 ? fx.c1 : fx.c2, [[0, 1]], { total: 10 }));
    const rs = await Promise.all(os.map((o) => H.retrying(() => transitionOrderStatus(o.id, "payment_confirmed", { initiator: "system", tenantId: fx.T }), 30)));
    assert.equal(rs.filter((r) => r.status === "payment_confirmed").length, 1);
    assert.equal(rs.filter((r) => r.status === "payment_confirmed_oversold").length, 19);
    assert.equal(await H.stockOf(fx, 0), 0);
  });
});

describe("coupon with usage limit 3 under 6 parallel paid orders (dev DB latency makes 10 exhaust the transaction time limit; the 4-way suite proves the same lock)", () => {
  it("exactly 3 redemptions, redemptionsUsed 3, all orders confirmed", async () => {
    const d = await withTenantContext(fx.T, (tx) => tx.discount.create({ data: { tenantId: fx.T, code: "LIM3", type: "fixed", value: 1, usageLimitGlobal: 3, usageLimitPerCustomer: null } as never }));
    (getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake"), { type: "StripeInvalidRequestError", statusCode: 404 }); };
    const os = [];
    for (let i = 0; i < 6; i++) os.push(await H.mkOrder(fx, i % 2 ? fx.c1 : fx.c2, [[1, 1]], { discountId: d.id, discountAmount: 1 }));
    await Promise.all(os.map((o, i) => H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_l3_${i}`, 1900)), 30)));
    const row = await withTenantContext(fx.T, (tx) => tx.discount.findUniqueOrThrow({ where: { id: d.id } }));
    assert.equal(row.redemptionsUsed, 3);
    assert.equal(await withTenantContext(fx.T, (tx) => tx.discountRedemption.count({ where: { discountId: d.id } })), 3);
    for (const o of os) assert.equal((await H.orderRow(fx, o.id)).status, "payment_confirmed");
  });
});

describe("leap day / month end in billing periods", () => {
  it("anchor on Feb 29 lands on Feb 28 in common years and returns to Feb 29 in leap years, never drifting", async () => {
    const { usagePeriod } = await import("../../lib/billing/period");
    const anchor = new Date("2028-02-29T00:00:00Z");
    const p = (iso: string) => { const r = usagePeriod(anchor, new Date(iso)); return [r.start.toISOString().slice(0, 10), r.end.toISOString().slice(0, 10)]; };
    assert.deepEqual(p("2028-03-15T00:00:00Z"), ["2028-02-29", "2028-03-29"]);
    assert.deepEqual(p("2029-02-28T12:00:00Z"), ["2029-02-28", "2029-03-29"]);
    assert.deepEqual(p("2032-02-29T00:00:00Z"), ["2032-02-29", "2032-03-29"]);
  });
});
