// Model-based / stateful test (real Neon, THROWAWAY tenant, purged; Stripe + email faked). Random sequences of Stripe events are applied to the REAL
// handlers and compared with a tiny reference model of the charge after EVERY step; assertPaymentInvariants runs after every step too.
// Actions: confirm payment (maybe duplicated), partial refund succeeded, full refund succeeded, refund FAILED (undo), stale refund event (smaller amount),
// duplicate of the last refund event. Reference model: the order's refundedAmount equals the live charge's amount_refunded after any step that
// delivers fresh charge state; stale events never lower it; failures lower it to the live figure; status 'refunded' iff money fully returned;
// stock equals initial - qty while live and initial again only while fully refunded.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { assertPaymentInvariants } = await import("../helpers/payment-invariants.mts");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { processChargeRefunded, processRefundFailed } = await import("../../lib/stripe/handlers/refund");
const { inngest } = await import("../../lib/inngest/client");
const { getStripe } = await import("../../lib/stripe/client");

await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake"), { type: "StripeInvalidRequestError" }); };
const fx = await H.seedTenant("business", [10], [500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

const okAccount = async () => true;
const charge = (pi: string, refunded: number, total: number) => ({ id: `ch_${pi}`, object: "charge", payment_intent: pi, amount: total, amount_refunded: refunded, refunded: refunded >= total, currency: "usd", metadata: {} });
const rEvent = (c: unknown) => ({ id: `evt_${Math.random().toString(36).slice(2)}`, type: "charge.refunded", data: { object: c } }) as never;
const refundsFor = (refunded: number) => (refunded > 0 ? [{ id: `re_${refunded}`, status: "succeeded", amount: refunded }] : []);
const refundDeps = (refunded: number) => ({ listRefunds: async () => refundsFor(refunded) as never, sendEmail: async () => {}, accountMatchesTenant: okAccount });

type Act = { k: "partial"; pct: number } | { k: "full" } | { k: "fail" } | { k: "stale" } | { k: "dup" } | { k: "dupConfirm" };
const actArb: fc.Arbitrary<Act> = fc.oneof(
  fc.integer({ min: 1, max: 99 }).map((pct) => ({ k: "partial" as const, pct })),
  fc.constant({ k: "full" as const }), fc.constant({ k: "fail" as const }), fc.constant({ k: "stale" as const }), fc.constant({ k: "dup" as const }), fc.constant({ k: "dupConfirm" as const }),
);

test("random event sequences keep the order consistent with the reference model and all invariants", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 2, max: 5 }).chain((qty) => fc.tuple(fc.constant(qty), fc.array(actArb, { minLength: 1, maxLength: 6 }))), async ([qty, acts]) => {
      const totalMinor = 1000 * qty;
      const o = await H.mkOrder(fx, fx.c1, [[0, qty]], { total: totalMinor / 100 });
      const pi = `pi_${fx.sub}_${Math.random().toString(36).slice(2, 8)}`;
      const s0 = await H.stockOf(fx, 0);
      const confirm = H.sessionEvent(o.id, o.session, pi, totalMinor);
      await H.retrying(() => handlePaymentConfirmation(confirm));
      // model
      let live = 0; // Stripe's live amount_refunded (minor)
      let lastEvt: { c: unknown; refunded: number } | null = null;
      const check = async (step: string) => {
        const r = await H.orderRow(fx, o.id);
        const dbRefunded = Math.round(Number(r.refundedAmount) * 100);
        assert.equal(dbRefunded, live, `[${step}] refundedAmount ${dbRefunded} != live ${live}`);
        assert.equal(r.status, live >= totalMinor ? "refunded" : "payment_confirmed", `[${step}] status`);
        assert.equal(await H.stockOf(fx, 0), live >= totalMinor ? s0 : s0 - qty, `[${step}] stock`);
        await assertPaymentInvariants(fx.T, step);
      };
      await check("confirmed");
      for (const [i, a] of acts.entries()) {
        const step = `${i}:${a.k}`;
        if (a.k === "partial" || a.k === "full") {
          const target = a.k === "full" ? totalMinor : Math.min(totalMinor - 1, Math.max(live, Math.floor((totalMinor * a.pct) / 100)));
          if (target < live) continue; // refunds only grow at Stripe
          live = target;
          const c = charge(pi, live, totalMinor);
          lastEvt = { c, refunded: live };
          await H.retrying(() => processChargeRefunded(rEvent(c), refundDeps(live) as never));
        } else if (a.k === "stale" && live > 0) {
          const c = charge(pi, Math.floor(live / 2), totalMinor);
          await H.retrying(() => processChargeRefunded(rEvent(c), refundDeps(Math.floor(live / 2)) as never)); // late, older payload: must not lower
        } else if (a.k === "dup" && lastEvt) {
          await H.retrying(() => processChargeRefunded(rEvent(lastEvt!.c), refundDeps(lastEvt!.refunded) as never));
        } else if (a.k === "dupConfirm") {
          await H.retrying(() => handlePaymentConfirmation(confirm));
        } else if (a.k === "fail" && live > 0) {
          // the LAST refund failed at Stripe: live drops by that refund (model: back to the previous cumulative figure, here 0 for simplicity)
          const failed = live;
          live = 0;
          const failEvent = { id: `evt_${Math.random().toString(36).slice(2)}`, type: "refund.failed", data: { object: { id: `re_${failed}`, status: "failed", charge: `ch_${pi}`, amount: failed, failure_reason: "expired_or_canceled_card" } } } as never;
          await H.retrying(() => processRefundFailed(failEvent, { retrieveCharge: async () => charge(pi, 0, totalMinor) as never, alertStaff: async () => {}, accountMatchesTenant: okAccount } as never));
          lastEvt = null;
        } else continue;
        await check(step);
      }
    }),
    { seed: 20261211, numRuns: 12 },
  );
});
