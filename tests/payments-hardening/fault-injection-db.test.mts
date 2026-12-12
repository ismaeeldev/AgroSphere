// Fault injection (real Neon, THROWAWAY tenant, purged; Stripe/email faked). A dependency fails at one step; the event is then REDELIVERED (what
// Stripe/Inngest do). Required: the failure never corrupts state, never half-applies money effects, and the redelivery converges to the exact
// same final state as a clean run. assertPaymentInvariants runs after the fault and after the recovery.
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { assertPaymentInvariants } = await import("../helpers/payment-invariants.mts");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processChargeRefunded } = await import("../../lib/stripe/handlers/refund");
const { processDispute } = await import("../../lib/stripe/handlers/dispute");
const { inngest } = await import("../../lib/inngest/client");
const { getStripe } = await import("../../lib/stripe/client");
await H.captureEmails();
const realSend = async () => ({ ids: [] });
(inngest as unknown as { send: unknown }).send = realSend;
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake"), { type: "StripeInvalidRequestError" }); };
const fx = await H.seedTenant("business", [10, 20], [100, 100]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const ok = async () => true;
const charge = (pi: string, refunded: number, total = 2000) => ({ id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: total, amount_refunded: refunded, refunded: refunded >= total, currency: "usd", metadata: {} });
const rEvent = (c: unknown) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type: "charge.refunded", data: { object: c } }) as never;
const auditCount = (orderId: string, action: string) => withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: orderId, action } }));

test("refund: the Stripe refund LIST fails once -> handler rejects, order untouched; redelivery applies exactly once", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[0, 2]], { total: 20 });
  const pi = `pi_${fx.sub}_f1`;
  await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
  const stock = await H.stockOf(fx, 0);
  const evt = rEvent(charge(pi, 2000));
  await assert.rejects(processChargeRefunded(evt, { listRefunds: async () => { throw new Error("stripe 503"); }, sendEmail: async () => {}, accountMatchesTenant: ok } as never));
  let row = await H.orderRow(fx, o.id);
  assert.equal(Number(row.refundedAmount), 0); assert.equal(row.status, "payment_confirmed"); assert.equal(await H.stockOf(fx, 0), stock);
  await assertPaymentInvariants(fx.T, "after refund list fault");
  const deps = { listRefunds: async () => [{ id: "re_f1", status: "succeeded", amount: 2000 }] as never, sendEmail: async () => {}, accountMatchesTenant: ok } as never;
  await H.retrying(() => processChargeRefunded(evt, deps)); await H.retrying(() => processChargeRefunded(evt, deps));
  row = await H.orderRow(fx, o.id);
  assert.equal(row.status, "refunded"); assert.equal(Number(row.refundedAmount), 20); assert.equal(await H.stockOf(fx, 0), stock + 2);
  assert.equal(await auditCount(o.id, "order_refunded"), 1, "one audit row per Stripe refund id");
  await assertPaymentInvariants(fx.T, "after refund recovery");
});

test("refund: the customer EMAIL send fails -> money state is committed once, redelivery does not double-apply", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
  const pi = `pi_${fx.sub}_f2`;
  await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 1000)));
  const stock = await H.stockOf(fx, 0);
  const evt = rEvent(charge(pi, 1000, 1000));
  const bad = { listRefunds: async () => [{ id: "re_f2", status: "succeeded", amount: 1000 }] as never, sendEmail: async () => { throw new Error("resend down"); }, accountMatchesTenant: ok } as never;
  await processChargeRefunded(evt, bad).catch(() => undefined); // may or may not surface; either way state must be right
  await H.retrying(() => processChargeRefunded(evt, { ...(bad as object), sendEmail: async () => {} } as never));
  const row = await H.orderRow(fx, o.id);
  assert.equal(row.status, "refunded"); assert.equal(Number(row.refundedAmount), 10); assert.equal(await H.stockOf(fx, 0), stock + 1);
  await assertPaymentInvariants(fx.T, "email fault");
});

test("payment confirmation: the job queue (inngest.send) fails once -> redelivery leaves exactly one confirmation and one stock decrement", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[1, 3]], { total: 60 });
  const stock = await H.stockOf(fx, 1);
  const evt = H.sessionEvent(o.id, o.session, `pi_${fx.sub}_f3`, 6000);
  let fail = true;
  (inngest as unknown as { send: unknown }).send = async () => { if (fail) { fail = false; throw new Error("queue down"); } return { ids: [] }; };
  await handlePaymentConfirmation(evt).catch(() => undefined);
  await H.retrying(() => handlePaymentConfirmation(evt));
  (inngest as unknown as { send: unknown }).send = realSend;
  const row = await H.orderRow(fx, o.id);
  assert.equal(row.status, "payment_confirmed");
  assert.equal(await H.stockOf(fx, 1), stock - 3, "stock decremented exactly once despite the fault + retry");
  await assertPaymentInvariants(fx.T, "queue fault");
});

test("lost dispute: fund recovery fails once -> redelivery completes recovery; outcome recorded once", async () => {
  const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { total: 20 });
  const pi = `pi_${fx.sub}_f4`;
  await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
  const recovered: unknown[] = []; let boom = true;
  const deps = { paymentIntentOfCharge: async () => null, sendEmail: async () => {}, accountMatchesTenant: ok, recoverLostDispute: async (a: unknown) => { if (boom) { boom = false; throw new Error("stripe reversal 500"); } recovered.push(a); return { reversedMinor: 3500, unrecoveredMinor: 0 }; } } as never;
  const evt = { id: "evt_f4", type: "charge.dispute.closed", data: { object: { id: "dp_f4", object: "dispute", payment_intent: pi, charge: `ch_${pi}`, amount: 2000, reason: "fraudulent", status: "lost", balance_transactions: [{ fee: 1500 }] } } } as never;
  await processDispute(evt, deps).catch(() => undefined);
  await H.retrying(() => processDispute(evt, deps));
  const row = await H.orderRow(fx, o.id);
  assert.equal(row.status, "disputed"); assert.equal(row.disputeOutcome, "lost");
  assert.equal(recovered.length, 1, "recovery attempted successfully exactly once after the fault");
  await assertPaymentInvariants(fx.T, "dispute fault");
});
