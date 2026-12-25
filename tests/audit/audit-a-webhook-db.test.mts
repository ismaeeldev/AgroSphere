// audit-a: webhook HANDLERS against real Neon on a THROWAWAY tenant (tag auda, purged): out-of-order / duplicate / replayed / stale events, refund + dispute lifecycle,
// payment confirmed by the webhook alone (the customer's redirect never happened). Stripe and email are fakes; nothing leaves the machine.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-webhook-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processChargeRefunded, processRefundFailed } = await import("../../lib/stripe/handlers/refund");
const { processDispute } = await import("../../lib/stripe/handlers/dispute");
const { preflightEvent, EventParkedError } = await import("../../lib/stripe/webhook-guards");
const { getStripe } = await import("../../lib/stripe/client");
const { inngest } = await import("../../lib/inngest/client");

const emails = await H.captureEmails();
void emails;
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake: no such payment intent"), { type: "StripeInvalidRequestError", statusCode: 404 }); };
const fx = await H.seedTenant("business", [10, 20], [20, 20]);
const connectAccount = "acct_audita_fake";

const okAccount = async () => true;
const refundDeps = (refunds: { id: string; status: string; amount: number; metadata?: Record<string, string> }[]) => ({ listRefunds: async () => refunds as never, sendEmail: async () => {}, accountMatchesTenant: okAccount });
const chargeOf = (pi: string, over: Record<string, unknown> = {}) => ({ id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: 2000, amount_refunded: 0, refunded: false, currency: "usd", metadata: {}, ...over });
const refundEvent = (charge: unknown, id = `evt_${Math.random().toString(36).slice(2)}`) => ({ id, type: "charge.refunded", data: { object: charge } }) as never;
const disputeObj = (pi: string, over: Record<string, unknown> = {}) => ({ id: "dp_1", object: "dispute", payment_intent: pi, charge: `ch_${pi}`, amount: 2000, reason: "fraudulent", status: "needs_response", evidence_details: { due_by: Math.floor(Date.now() / 1000) + 7 * 86400 }, ...over });
const disputeEvent = (type: string, obj: unknown) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type, data: { object: obj } }) as never;
const dispDeps = (recoveries: unknown[] = []) => ({ paymentIntentOfCharge: async () => null, sendEmail: async () => {}, accountMatchesTenant: okAccount, recoverLostDispute: async (a: unknown) => { recoveries.push(a); return { reversedMinor: 0, unrecoveredMinor: 0 }; } });

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("payment confirmed by the webhook alone", () => {
  it("pending order + checkout.session.completed (no redirect, no customer request): confirmed, stock once, tax/total from Stripe; duplicate and 5 concurrent deliveries change nothing", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 3]], { total: 30 });
    const s0 = await H.stockOf(fx, 0);
    const e = H.sessionEvent(o.id, o.session, `pi_${fx.sub}_a`, 3000, 150);
    await H.retrying(() => handlePaymentConfirmation(e));
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "payment_confirmed");
    assert.equal(Math.round(Number(r.total) * 100), 3150);
    assert.equal(Math.round(Number(r.tax) * 100), 150);
    assert.equal(await H.stockOf(fx, 0), s0 - 3);
    await Promise.all(Array.from({ length: 5 }, () => H.retrying(() => handlePaymentConfirmation(e))));
    assert.equal(await H.stockOf(fx, 0), s0 - 3, "no second decrement");
    assert.equal((await H.orderRow(fx, o.id)).status, "payment_confirmed");
  });
  it("a settled Session whose amount does not match the order is parked (not confirmed), once", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
    const s0 = await H.stockOf(fx, 0);
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_mm`, 900)));
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${fx.sub}_mm`, 900)));
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "pending");
    assert.equal(await H.stockOf(fx, 0), s0);
    const alerts = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "stripe_webhook_amount_mismatch" } }));
    assert.equal(alerts, 1);
  });
});

describe("refund ordering, replay and failure", () => {
  it("a refund event that arrives BEFORE the payment is parked (retryable), then applies once the payment confirmed", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { total: 20 });
    const pi = `pi_${fx.sub}_early`;
    const ch = chargeOf(pi, { amount_refunded: 500, metadata: { orderId: o.id } });
    const alerts: unknown[] = [];
    const guardDeps = { findOrderByPaymentIntent: async () => null, loadOrder: async () => null, chargePaymentIntent: async () => pi, alert: async (a: unknown) => { alerts.push(a); } };
    await assert.rejects(() => preflightEvent(refundEvent(ch), guardDeps as never), (e: unknown) => e instanceof EventParkedError);
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
    const { defaultGuardDeps } = await import("../../lib/stripe/webhook-guards");
    assert.equal(await preflightEvent(refundEvent(ch), { ...defaultGuardDeps, alert: async () => {} }), "proceed");
    await processChargeRefunded(refundEvent(ch), refundDeps([{ id: "re_e1", status: "succeeded", amount: 500, metadata: { initiatedBy: "staff" } }]) as never);
    assert.equal(Number((await H.orderRow(fx, o.id)).refundedAmount), 5);
  });
  it("refundedAmount is monotonic: a stale event (smaller amount_refunded) arriving late never lowers it; a full refund moves the order to refunded and restores stock once", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 2]], { total: 20 });
    const pi = `pi_${fx.sub}_mono`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
    const s1 = await H.stockOf(fx, 0);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 1500 })), refundDeps([{ id: "re_m1", status: "succeeded", amount: 1500 }]) as never);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 500 })), refundDeps([{ id: "re_m0", status: "succeeded", amount: 500 }]) as never);
    assert.equal(Number((await H.orderRow(fx, o.id)).refundedAmount), 15, "stale 5.00 event must not lower 15.00");
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 2000, refunded: true })), refundDeps([{ id: "re_m1", status: "succeeded", amount: 1500 }, { id: "re_m2", status: "succeeded", amount: 500 }]) as never);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 2000, refunded: true })), refundDeps([{ id: "re_m1", status: "succeeded", amount: 1500 }, { id: "re_m2", status: "succeeded", amount: 500 }]) as never);
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "refunded");
    assert.equal(Number(r.refundedAmount), 20);
    assert.equal(await H.stockOf(fx, 0), s1 + 2, "stock restored exactly once across two deliveries");
  });
  it("a refund that FAILS after the order was marked refunded puts it back and takes the stock out again", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 2]], { total: 20 });
    const pi = `pi_${fx.sub}_rf`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
    const s1 = await H.stockOf(fx, 0);
    await processChargeRefunded(refundEvent(chargeOf(pi, { amount_refunded: 2000, refunded: true })), refundDeps([{ id: "re_f1", status: "succeeded", amount: 2000 }]) as never);
    assert.equal((await H.orderRow(fx, o.id)).status, "refunded");
    assert.equal(await H.stockOf(fx, 0), s1 + 2);
    const alerts: unknown[] = [];
    const failEvent = { id: "evt_rfail", type: "refund.failed", data: { object: { id: "re_f1", status: "failed", charge: `ch_${pi}`, amount: 2000, failure_reason: "expired_or_canceled_card" } } } as never;
    const deps = { retrieveCharge: async () => chargeOf(pi, { amount_refunded: 0, refunded: false }) as never, alertStaff: async (a: unknown) => { alerts.push(a); }, accountMatchesTenant: okAccount };
    await processRefundFailed(failEvent, deps as never);
    await processRefundFailed(failEvent, deps as never);
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "payment_confirmed");
    assert.equal(Number(r.refundedAmount), 0);
    assert.equal(await H.stockOf(fx, 0), s1, "stock taken out again, once");
    assert.equal(alerts.length, 1, "one staff alert across a replay");
  });
});

describe("dispute lifecycle", () => {
  it("closed-before-created, duplicate and updated events: one outcome, one recovery per delivery set, never a second 'opened'", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { total: 20 });
    const pi = `pi_${fx.sub}_dp`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
    const rec: unknown[] = [];
    const deps = dispDeps(rec) as never;
    // .closed (lost) arrives before .created
    await processDispute(disputeEvent("charge.dispute.closed", disputeObj(pi, { status: "lost", balance_transactions: [{ fee: 1500 }] })), deps);
    let r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "disputed");
    assert.equal(r.disputeOutcome, "lost");
    assert.equal(rec.length, 1);
    assert.deepEqual({ amount: (rec[0] as { disputeAmountMinor: number }).disputeAmountMinor, fee: (rec[0] as { disputeFeeMinor: number }).disputeFeeMinor }, { amount: 2000, fee: 1500 });
    // late .created / .updated must not clear the outcome nor re-open it
    await processDispute(disputeEvent("charge.dispute.created", disputeObj(pi)), deps);
    await processDispute(disputeEvent("charge.dispute.updated", disputeObj(pi)), deps);
    r = await H.orderRow(fx, o.id);
    assert.equal(r.disputeOutcome, "lost");
    assert.equal(r.status, "disputed");
    // redelivery of the lost event: the recovery is retried (idempotent by key at Stripe) but audit rows are not duplicated
    await processDispute(disputeEvent("charge.dispute.closed", disputeObj(pi, { status: "lost" })), deps);
    const closedAudits = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "order_dispute_closed" } }));
    assert.equal(closedAudits, 1);
    // a refund attempt on a lost dispute is refused at the route level (covered by the route matrix); here: status stays disputed
    void connectAccount;
  });
  it("dispute won after open: the order returns to the status it had", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[1, 1]], { total: 20 });
    const pi = `pi_${fx.sub}_dw`;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi, 2000)));
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { status: "shipped" } }));
    const deps = dispDeps() as never;
    await processDispute(disputeEvent("charge.dispute.created", disputeObj(pi)), deps);
    assert.equal((await H.orderRow(fx, o.id)).status, "disputed");
    await processDispute(disputeEvent("charge.dispute.closed", disputeObj(pi, { status: "won" })), deps);
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "shipped");
    assert.equal(r.disputeOutcome, "won");
  });
});

describe("Stripe Connect account status webhooks (payments gate)", () => {
  it("restricted flips the store off ONCE (one owner email across replays), recovery flips it on, a merely 'verifying' account changes nothing, deauthorisation clears both flags", async () => {
    const { handleAccountStatusWebhook } = await import("../../lib/stripe/handlers/account-status");
    const acct = `acct_audita_${fx.sub}`;
    await prisma.tenant.update({ where: { id: fx.T }, data: { stripeConnectAccountId: acct, stripeOnboardingComplete: true, stripeDetailsSubmitted: true, ownerEmail: `owner@${fx.sub}.example.test`, ownerName: "Owner" } });
    const sent = await H.captureEmails();
    let current: Record<string, unknown> = {};
    (getStripe() as unknown as { accounts: { retrieve: unknown } }).accounts.retrieve = async () => ({ id: acct, ...current });
    const ev = (type: string) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type, account: acct, data: { object: { id: acct } } }) as never;
    const tenantFlags = async () => prisma.tenant.findUniqueOrThrow({ where: { id: fx.T }, select: { stripeOnboardingComplete: true, stripeDetailsSubmitted: true } });
    // pending verification: neither restricted nor complete -> no change, no email
    current = { details_submitted: true, capabilities: { transfers: "pending", card_payments: "active" }, requirements: { currently_due: [], past_due: [], disabled_reason: null } };
    await handleAccountStatusWebhook(ev("account.updated"));
    assert.equal((await tenantFlags()).stripeOnboardingComplete, true);
    assert.equal(sent.length, 0);
    // restricted: flips off, one email, replay sends nothing more
    current = { details_submitted: true, capabilities: { transfers: "inactive", card_payments: "active" }, requirements: { currently_due: ["x"], past_due: ["x"], disabled_reason: "requirements.past_due" } };
    await handleAccountStatusWebhook(ev("account.updated"));
    await handleAccountStatusWebhook(ev("account.updated"));
    assert.equal((await tenantFlags()).stripeOnboardingComplete, false);
    assert.equal(sent.length, 1, "one owner email per genuine true->false transition");
    // recovery
    current = { details_submitted: true, capabilities: { transfers: "active", card_payments: "active" }, requirements: { currently_due: [], past_due: [], disabled_reason: null } };
    await handleAccountStatusWebhook(ev("account.updated"));
    assert.equal((await tenantFlags()).stripeOnboardingComplete, true);
    // out-of-order stale snapshot: the handler trusts the CURRENT account, not the event body
    await handleAccountStatusWebhook({ ...(ev("account.updated") as object), data: { object: { id: acct, capabilities: { transfers: "inactive" }, details_submitted: false } } } as never);
    assert.equal((await tenantFlags()).stripeOnboardingComplete, true);
    // deauthorised
    await handleAccountStatusWebhook(ev("account.application.deauthorized"));
    const f = await tenantFlags();
    assert.deepEqual([f.stripeOnboardingComplete, f.stripeDetailsSubmitted], [false, false]);
    await prisma.tenant.update({ where: { id: fx.T }, data: { stripeConnectAccountId: null } });
  });
});

describe("late and duplicate payments are refunded, once, and never touch stock", () => {
  const piState = new Map<string, { amount: number; refunded: number }>();
  const refundCalls: { pi: string; amount: number; key?: string }[] = [];
  let failRefund = false;
  const wire = () => {
    const s = getStripe() as unknown as { paymentIntents: { retrieve: unknown }; refunds: { create: unknown } };
    s.paymentIntents.retrieve = async (id: string) => {
      const c = piState.get(id);
      if (!c) throw Object.assign(new Error("no such payment intent"), { type: "StripeInvalidRequestError", statusCode: 404 });
      return { id, latest_charge: { id: `ch_${id}`, amount: c.amount, amount_refunded: c.refunded } };
    };
    s.refunds.create = async (p: { payment_intent: string; amount: number }, o: { idempotencyKey?: string }) => {
      if (failRefund) throw Object.assign(new Error("stripe is down"), { type: "StripeAPIError", statusCode: 500 });
      refundCalls.push({ pi: p.payment_intent, amount: p.amount, key: o?.idempotencyKey });
      const c = piState.get(p.payment_intent)!;
      c.refunded += p.amount;
      return { id: `re_late_${refundCalls.length}`, status: "succeeded" };
    };
  };
  it("payment lands on an order that was cancelled meanwhile: full auto-refund of THAT payment, stock untouched, one audit row, redelivery refunds nothing more", async () => {
    wire();
    const o = await H.mkOrder(fx, fx.c1, [[0, 2]], { status: "cancelled", total: 20, extra: { cancelledBy: "customer" } });
    const pi = `pi_${fx.sub}_late1`;
    piState.set(pi, { amount: 2000, refunded: 0 });
    const s0 = await H.stockOf(fx, 0);
    const e = H.sessionEvent(o.id, o.session, pi, 2000);
    await H.retrying(() => handlePaymentConfirmation(e));
    assert.deepEqual(refundCalls.map((c) => [c.pi, c.amount]), [[pi, 2000]]);
    const r = await H.orderRow(fx, o.id);
    assert.equal(r.status, "cancelled");
    assert.equal(r.stripePaymentIntentId, pi, "remembered AFTER the refund succeeded so charge.refunded resolves the order");
    assert.equal(await H.stockOf(fx, 0), s0);
    await H.retrying(() => handlePaymentConfirmation(e));
    assert.equal(refundCalls.length, 1, "redelivery: no second refund");
    const audits = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "order_late_payment_refunded" } }));
    assert.equal(audits, 1);
  });
  it("a SECOND payment for an order that is already paid refunds the second PaymentIntent only", async () => {
    wire();
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { total: 10 });
    const pi1 = `pi_${fx.sub}_dbl1`;
    const pi2 = `pi_${fx.sub}_dbl2`;
    piState.set(pi1, { amount: 1000, refunded: 0 });
    piState.set(pi2, { amount: 1000, refunded: 0 });
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, pi1, 1000)));
    const n = refundCalls.length;
    await H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, `${o.session}_second`, pi2, 1000)));
    assert.deepEqual(refundCalls.slice(n).map((c) => [c.pi, c.amount]), [[pi2, 1000]]);
    assert.equal((await H.orderRow(fx, o.id)).stripePaymentIntentId, pi1);
    assert.equal((await H.orderRow(fx, o.id)).status, "payment_confirmed");
  });
  it("Stripe down during the auto-refund: the handler throws (job retries), exactly ONE failure audit row is written, and the retry refunds once Stripe is back", async () => {
    wire();
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_failed", total: 10 });
    const pi = `pi_${fx.sub}_late2`;
    piState.set(pi, { amount: 1000, refunded: 0 });
    failRefund = true;
    const e = H.sessionEvent(o.id, o.session, pi, 1000);
    await assert.rejects(() => handlePaymentConfirmation(e));
    await assert.rejects(() => handlePaymentConfirmation(e));
    const failedAudits = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, targetId: o.id, action: "order_late_payment_refund_failed" } }));
    assert.equal(failedAudits, 1, "alert is single across retries");
    failRefund = false;
    const n = refundCalls.length;
    await H.retrying(() => handlePaymentConfirmation(e));
    assert.equal(refundCalls.length, n + 1);
    assert.equal(refundCalls.at(-1)!.amount, 1000);
  });
});
