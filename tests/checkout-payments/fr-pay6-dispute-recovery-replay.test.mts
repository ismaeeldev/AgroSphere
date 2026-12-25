// PAY-6 (payment audit 2026-12): lost-dispute recovery must be exactly-once even when the event is replayed (Inngest retry within 24h, or the
// reconciliation sweep AFTER Stripe's 24h idempotency window). The key was fixed while the amount was recomputed from the live transfer, so a
// retry after a partial success sent a different amount under the same key (idempotency_error forever) and a replay after 24h reversed AGAIN.
import { test } from "node:test";
import assert from "node:assert/strict";
const { recoverLostDisputeFromCompany } = await import("../../lib/payments/dispute-recovery");

type Rev = { id: string; amount: number; metadata: Record<string, string> };
function fakeStripe(transferAmount: number, opts: { keyTtl?: boolean } = {}) {
  const reversals: Rev[] = [];
  const cache = new Map<string, { amount: number }>();
  const calls: { amount: number; key: string }[] = [];
  const stripe = {
    paymentIntents: { retrieve: async () => ({ latest_charge: "ch_1" }) },
    charges: { retrieve: async () => ({ transfer: { id: "tr_1", amount: transferAmount, get amount_reversed() { return reversals.reduce((s, r) => s + r.amount, 0); } } }) },
    transfers: {
      listReversals: async () => ({ data: reversals, has_more: false }),
      createReversal: async (_id: string, p: { amount: number; metadata: Record<string, string> }, o: { idempotencyKey: string }) => {
        calls.push({ amount: p.amount, key: o.idempotencyKey });
        const hit = cache.get(o.idempotencyKey);
        if (hit && !opts.keyTtl) {
          if (hit.amount !== p.amount) throw Object.assign(new Error("idempotency_error: same key different params"), { code: "idempotency_error" });
          return { id: "rev_cached" };
        }
        cache.set(o.idempotencyKey, { amount: p.amount });
        reversals.push({ id: `rev_${reversals.length}`, amount: p.amount, metadata: p.metadata });
        return { id: `rev_${reversals.length}` };
      },
    },
  };
  return { stripe, reversals, calls };
}
const args = { paymentIntentId: "pi_1", orderId: "o_1", disputeId: "dp_1", disputeAmountMinor: 3000, disputeFeeMinor: 1500 };

test("replay after Stripe's 24h key window does NOT reverse a second time", async () => {
  const f = fakeStripe(10000, { keyTtl: true }); // room 10000 >= wanted 4500
  const a = await recoverLostDisputeFromCompany(args, f.stripe as never);
  const b = await recoverLostDisputeFromCompany(args, f.stripe as never);
  assert.equal(f.reversals.reduce((s, r) => s + r.amount, 0), 4500, "company recovered exactly the wanted amount once");
  assert.equal(a.reversedMinor, 4500);
  assert.equal(b.reversedMinor, 4500, "reports total recovered, not 0");
  assert.equal(b.unrecoveredMinor, 0);
});

test("retry within 24h after a success never sends a different amount under a used key", async () => {
  const f = fakeStripe(6000); // wanted 4500, room 6000; after first reversal room is 1500 < wanted -> old code recomputed 1500 under the SAME key
  await recoverLostDisputeFromCompany(args, f.stripe as never);
  await assert.doesNotReject(recoverLostDisputeFromCompany(args, f.stripe as never));
  assert.equal(f.reversals.reduce((s, r) => s + r.amount, 0), 4500);
});

test("partial room: recovers what is possible once and reports the rest as unrecovered", async () => {
  const f = fakeStripe(3000);
  const a = await recoverLostDisputeFromCompany(args, f.stripe as never);
  const b = await recoverLostDisputeFromCompany(args, f.stripe as never);
  assert.deepEqual([a.reversedMinor, a.unrecoveredMinor], [3000, 1500]);
  assert.deepEqual([b.reversedMinor, b.unrecoveredMinor], [3000, 1500]);
  assert.equal(f.reversals.length, 1);
});

test("a different dispute on the same transfer is unaffected by the first dispute's reversals", async () => {
  const f = fakeStripe(20000);
  await recoverLostDisputeFromCompany(args, f.stripe as never);
  const c = await recoverLostDisputeFromCompany({ ...args, disputeId: "dp_2" }, f.stripe as never);
  assert.equal(c.reversedMinor, 4500);
  assert.equal(f.reversals.length, 2);
});
