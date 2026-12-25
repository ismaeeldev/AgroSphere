// audit-a: customer self-cancellation (3-phase, SRS 3.5.1b) and the reconciliation sweep, against real Neon (THROWAWAY tenant, tag auda, purged), Stripe/Inngest/email faked.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-cancel-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { getStripe } = await import("../../lib/stripe/client");
const { inngest } = await import("../../lib/inngest/client");
const sm = await import("../../lib/orders/state-machine");
const { reconcilePendingRefundsForTenant, emptyResult } = await import("../../lib/reconciliation/sweep");
await H.captureEmails();
const staffAlerts: unknown[] = [];
(inngest as unknown as { send: unknown }).send = async (e: { name?: string; data?: unknown }) => { if (e?.name === "order/staff-alert.v1") staffAlerts.push(e.data); return { ids: ["x"] }; };

const fx = await H.seedTenant("business", [10, 20], [100, 100]);
const stripe = getStripe() as unknown as { paymentIntents: { retrieve: unknown }; refunds: { create: unknown }; checkout: { sessions: { expire: unknown } } };
const state = { chargeAmount: 0, refunded: 0, failRefund: false, failRetrieve: false, refunds: [] as { amount: number; key?: string }[] };
stripe.paymentIntents.retrieve = async (id: string) => {
  if (state.failRetrieve) throw Object.assign(new Error("connection reset"), { type: "StripeConnectionError" });
  return { id, latest_charge: { id: "ch_c", amount: state.chargeAmount, amount_refunded: state.refunded } };
};
stripe.refunds.create = async (p: { amount: number }, o: { idempotencyKey?: string }) => {
  if (state.failRefund) throw Object.assign(new Error("card closed"), { type: "StripeInvalidRequestError", code: "charge_disputed", statusCode: 400 });
  state.refunds.push({ amount: p.amount, key: o?.idempotencyKey });
  state.refunded += p.amount;
  return { id: `re_${state.refunds.length}`, status: "succeeded" };
};
const setCharge = (minor: number) => { state.chargeAmount = minor; state.refunded = 0; state.failRefund = false; state.failRetrieve = false; };
const paid = (qty: number, total: number, pi: string) => H.mkOrder(fx, fx.c1, [[0, qty]], { status: "payment_confirmed", total, pi, extra: { stockDecrementedAt: new Date() } });

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("customer cancellation", () => {
  it("paid order: cancelled, refunded in full ONCE (5 parallel clicks), stock restored once, the others are told it is already cancelled", async () => {
    const s0 = await H.stockOf(fx, 0);
    setCharge(2000);
    const o = await paid(2, 20, `pi_${fx.sub}_c1`);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: { decrement: 2 } } })); // the paid order's units left the shelf
    const rs = await Promise.all(Array.from({ length: 5 }, () => H.retrying(() => sm.attemptCustomerCancellation(o.id, fx.c1))));
    assert.equal(rs.filter((r) => r.success).length, 1, JSON.stringify(rs));
    assert.ok(rs.filter((r) => !r.success).every((r) => r.error === "already_cancelled" || r.error === "already_processing"));
    assert.equal(state.refunds.length, 1);
    assert.equal(state.refunds[0].amount, 2000);
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "cancelled");
    assert.equal(r.cancelledBy, "customer");
    assert.equal(r.refundPendingAt, null);
    assert.equal(await H.stockOf(fx, 0), s0, "stock back exactly once");
  });
  it("Stripe refuses the refund: the order goes back to payment_confirmed, nothing is restored, staff are alerted, and a later retry uses a new idempotency generation", async () => {
    setCharge(1000);
    const o = await paid(1, 10, `pi_${fx.sub}_c2`);
    const s0 = await H.stockOf(fx, 0);
    state.failRefund = true;
    const alertsBefore = staffAlerts.length;
    const r = await sm.attemptCustomerCancellation(o.id, fx.c1);
    assert.equal(r.success, false);
    assert.equal(r.error, "refund_failed");
    assert.equal((await H.orderRow(fx, o.id)).status, "payment_confirmed");
    assert.equal(await H.stockOf(fx, 0), s0);
    assert.ok(staffAlerts.length > alertsBefore);
    state.failRefund = false;
    const again = await sm.attemptCustomerCancellation(o.id, fx.c1);
    assert.equal(again.success, true);
    assert.equal(state.refunds.at(-1)!.amount, 1000);
    assert.match(state.refunds.at(-1)!.key ?? "", /:v1$/, "second attempt = key generation v1, never a replay of the cached failure");
  });
  it("Stripe state unknown (network): the order stays CANCELLED with a refund-pending marker (money may have moved), and the sweep finishes it: refund, stock restored once", async () => {
    setCharge(3000);
    const o = await paid(3, 30, `pi_${fx.sub}_c3`);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: { decrement: 3 } } }));
    const s0 = await H.stockOf(fx, 0);
    state.failRetrieve = true;
    const r = await sm.attemptCustomerCancellation(o.id, fx.c1);
    assert.equal(r.error, "refund_unverified");
    const mid = await H.orderRow(fx, o.id);
    assert.equal(mid.status, "cancelled");
    assert.ok(mid.refundPendingAt, "durable marker for the sweep");
    assert.equal(await H.stockOf(fx, 0), s0, "stock must not return to the shelf before the money has gone back");
    state.failRetrieve = false;
    // age the marker past the settle grace and run the sweep for this tenant
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { refundPendingAt: new Date(Date.now() - 3600e3) } }));
    const { issueRefund } = await import("../../lib/payments/issue-refund");
    const deps = { listPaidSessions: null, confirmPayment: async () => {}, issueRefund, alertRefundFailed: async () => {}, replayRefundEvent: async () => {}, replayDisputeEvent: async () => {}, finalizeCancellation: sm.finalizeCustomerCancellation, findCancellationsNeedingFinalize: sm.findCustomerCancellationsNeedingFinalize };
    const res = emptyResult();
    await H.retrying(() => reconcilePendingRefundsForTenant(fx.T, deps as never, new Date(), res));
    assert.equal(res.refunds.succeeded, 1, JSON.stringify(res));
    assert.equal(state.refunds.at(-1)!.amount, 3000);
    // the refund webhook has not run (fake), so the DB refundedAmount is still 0: finalize holds the stock back until it lands
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { refundedAmount: 30 } }));
    const fin = await sm.finalizeCustomerCancellation(o.id, fx.T);
    assert.equal(fin.finalized, true);
    const fin2 = await sm.finalizeCustomerCancellation(o.id, fx.T);
    assert.equal(fin2.restored, false, "idempotent: restored once");
    assert.equal(await H.stockOf(fx, 0), s0 + 3);
  });
  it("staff already moved it to processing -> 'already begun processing', no refund, no state change; pending orders cancel without any refund; another customer's order is not_found", async () => {
    setCharge(1000);
    const proc = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "processing", total: 10, pi: `pi_${fx.sub}_c4`, extra: { stockDecrementedAt: new Date() } });
    const n = state.refunds.length;
    const r = await sm.attemptCustomerCancellation(proc.id, fx.c1);
    assert.equal(r.error, "already_processing");
    assert.equal((await H.orderRow(fx, proc.id)).status, "processing");
    const pend = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
    assert.equal((await sm.attemptCustomerCancellation(pend.id, fx.c1)).success, true);
    assert.equal((await H.orderRow(fx, pend.id)).status, "cancelled");
    const theirs = await H.mkOrder(fx, fx.c2, [[0, 1]], { total: 10 });
    assert.equal((await sm.attemptCustomerCancellation(theirs.id, fx.c1)).error, "not_found");
    assert.equal((await H.orderRow(fx, theirs.id)).status, "pending");
    assert.equal(state.refunds.length, n, "no refund for processing / pending / foreign orders");
  });
});

describe("A-014 cancelling an UNPAID order retires its open Stripe Session (a cancelled order must not stay payable)", () => {
  it("customer cancels a pending order: the Session is expired at Stripe; staff cancelling a pending order does the same; a paid order's Session is left alone", async () => {
    const expired: string[] = [];
    stripe.checkout.sessions.expire = async (id: string) => { expired.push(id); return { id, status: "expired" }; };
    const pend = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10, session: `cs_a014_${fx.sub}_1` });
    assert.equal((await sm.attemptCustomerCancellation(pend.id, fx.c1)).success, true);
    assert.deepEqual(expired, [`cs_a014_${fx.sub}_1`]);
    const pend2 = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10, session: `cs_a014_${fx.sub}_2` });
    const r = await sm.transitionOrderStatus(pend2.id, "cancelled", { initiator: "staff", tenantId: fx.T, cancelledBy: "staff" });
    assert.ok(r.success);
    const { expireOpenCheckoutSession } = await import("../../lib/orders/expire-session");
    assert.equal(await expireOpenCheckoutSession(fx.T, pend2.id), "expired");
    assert.ok(expired.includes(`cs_a014_${fx.sub}_2`));
    const paidOrder = await paid(1, 10, `pi_${fx.sub}_a014`);
    setCharge(1000);
    await sm.attemptCustomerCancellation(paidOrder.id, fx.c1);
    assert.ok(!expired.includes(paidOrder.session), "a paid order's Session is never expired by a cancellation");
  });
  it("a Stripe failure while expiring never fails the cancellation", async () => {
    stripe.checkout.sessions.expire = async () => { throw Object.assign(new Error("already complete"), { type: "StripeInvalidRequestError" }); };
    const pend = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10, session: `cs_a014_${fx.sub}_3` });
    assert.equal((await sm.attemptCustomerCancellation(pend.id, fx.c1)).success, true);
    assert.equal((await H.orderRow(fx, pend.id)).status, "cancelled");
  });
});
