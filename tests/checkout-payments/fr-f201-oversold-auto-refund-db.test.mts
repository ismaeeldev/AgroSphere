// F-201 regression (real Neon, THROWAWAY tenant, purged, fake Stripe): overdue paid oversold orders are refunded and cancelled ONCE by the
// daily sweep; recent orders, orders without a Stripe payment and non-oversold orders are left alone; a Stripe failure leaves the order oversold.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/checkout-payments/fr-f201-oversold-auto-refund-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { getStripe } = await import("../../lib/stripe/client");
const { runOversoldAutoRefund } = await import("../../lib/orders/oversold-auto-refund");
await H.captureEmails();

const fx = await H.seedTenant("business", [10, 20], [100, 100]);
const stripe = getStripe() as unknown as { paymentIntents: { retrieve: unknown }; refunds: { create: unknown } };
const state = { chargeAmount: 0, refunded: 0, fail: false, refunds: [] as { amount: number }[] };
stripe.paymentIntents.retrieve = async (id: string) => ({ id, latest_charge: { id: "ch_o", amount: state.chargeAmount, amount_refunded: state.refunded } });
stripe.refunds.create = async (p: { amount: number }) => {
  if (state.fail) throw Object.assign(new Error("card closed"), { type: "StripeInvalidRequestError", code: "charge_disputed", statusCode: 400 });
  state.refunds.push({ amount: p.amount });
  state.refunded += p.amount;
  return { id: `re_${state.refunds.length}`, status: "succeeded" };
};
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const oversold = (qty: number, total: number, pi: string | undefined, createdAt: Date, status = "payment_confirmed_oversold") =>
  H.mkOrder(fx, fx.c1, [[0, qty]], { status, total, ...(pi ? { pi } : {}), createdAt });

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("F-201 oversold auto-refund", () => {
  it("refunds and cancels an overdue paid oversold order exactly once, leaves the others", async () => {
    state.chargeAmount = 2000; state.refunded = 0; state.fail = false; state.refunds = [];
    const old = await oversold(2, 20, `pi_${fx.sub}_old`, hoursAgo(80));
    const recent = await oversold(1, 10, `pi_${fx.sub}_recent`, hoursAgo(5));
    const offPlatform = await oversold(1, 10, undefined, hoursAgo(100));
    const notOversold = await oversold(1, 10, `pi_${fx.sub}_proc`, hoursAgo(100), "processing");

    const r1 = await runOversoldAutoRefund(new Date(), undefined, { tenantId: fx.T });
    assert.ok(r1.refunded >= 1, JSON.stringify(r1));
    assert.equal(state.refunds.length, 1, "exactly one Stripe refund");
    assert.equal(state.refunds[0].amount, 2000, "refunded in full (minor units)");
    assert.equal((await H.orderRow(fx, old.id)).status, "refunded");
    assert.equal((await H.orderRow(fx, recent.id)).status, "payment_confirmed_oversold", "recent order untouched");
    assert.equal((await H.orderRow(fx, offPlatform.id)).status, "payment_confirmed_oversold", "off-platform order untouched");
    assert.equal((await H.orderRow(fx, notOversold.id)).status, "processing", "non-oversold order untouched");

    const r2 = await runOversoldAutoRefund(new Date(), undefined, { tenantId: fx.T });
    assert.equal(state.refunds.length, 1, "a second run never refunds again");
    assert.ok(r2.refunded === 0, JSON.stringify(r2));
  });

  it("a Stripe failure leaves the order oversold (staff can still resolve it) and does not stop the batch", async () => {
    state.chargeAmount = 1000; state.refunded = 0; state.fail = true; state.refunds = [];
    const stuck = await oversold(1, 10, `pi_${fx.sub}_stuck`, hoursAgo(90));
    const r = await runOversoldAutoRefund(new Date(), undefined, { tenantId: fx.T });
    assert.ok(r.failed >= 1, JSON.stringify(r));
    assert.equal((await H.orderRow(fx, stuck.id)).status, "payment_confirmed_oversold");
    state.fail = false;
  });
});
