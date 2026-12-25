// PAY-2 (payment audit 2026-12): a refund that FAILS after charge.refunded raised Order.refundedAmount must undo that
// (restore status/stock, lower refundedAmount). handleRefundFailed/processRefundFailed existed but nothing called them, so the
// router's failure events only alerted. The failure branch of processRefundUpdated must now invoke the undo step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Stripe from "stripe";
const { processRefundUpdated } = await import("../../lib/stripe/handlers/refund-updated");

const ev = (status: string, type: string) =>
  ({ id: "evt_pay2", type, data: { object: { id: "re_pay2", object: "refund", status, charge: "ch_pay2", payment_intent: "pi_pay2", amount: 1000, currency: "usd" } } }) as unknown as Stripe.Event;
const mk = (undone: string[]) => ({
  retrieveCharge: async () => ({}) as Stripe.Charge,
  replayChargeRefunded: async () => undefined,
  guard: { findOrderByPaymentIntent: async () => ({ tenantId: "t", orderId: "o" }) },
  alert: async () => undefined,
  notifyCustomer: async () => undefined,
  undoFailedRefund: async (e: Stripe.Event) => { undone.push(e.type); },
});

test("failed / canceled / refund.failed events run the undo step exactly once", async () => {
  for (const [status, type] of [["failed", "refund.failed"], ["canceled", "charge.refund.updated"], ["failed", "refund.updated"]] as const) {
    const undone: string[] = [];
    const r = await processRefundUpdated(ev(status, type), mk(undone) as never);
    assert.equal(r, "failure_recorded");
    assert.deepEqual(undone, [type], `${status}/${type}`);
  }
});

test("a succeeded refund never runs the undo step", async () => {
  const undone: string[] = [];
  await processRefundUpdated(ev("succeeded", "refund.updated"), mk(undone) as never);
  assert.deepEqual(undone, []);
});

test("if the undo step throws, staff are still alerted and the customer corrected, and the event is NOT acked (it is retried)", async () => {
  let notified = false, alerted = false;
  const d = { ...mk([]), alert: async () => { alerted = true; }, notifyCustomer: async () => { notified = true; }, undoFailedRefund: async () => { throw new Error("db down"); } };
  await assert.rejects(processRefundUpdated(ev("failed", "refund.failed"), d as never), /db down/);
  assert.equal(alerted, true); assert.equal(notified, true);
});

test("production wiring: the default deps use handleRefundFailed (not dead code any more)", () => {
  const s = readFileSync(new URL("../../lib/stripe/handlers/refund-updated.ts", import.meta.url), "utf8");
  assert.match(s, /undoFailedRefund:\s*handleRefundFailed/);
});
