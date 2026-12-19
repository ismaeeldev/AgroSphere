// F-3607: when a refund fails after the customer was told it was issued, the customer gets a correction e-mail (the webhook is injected; nothing is sent).
import { test } from "node:test";
import assert from "node:assert/strict";
import type Stripe from "stripe";
const { processRefundUpdated } = await import("../../lib/stripe/handlers/refund-updated");
const { buildRefundFailedEmail } = await import("../../lib/notifications/refunds-disputes");

const failedEvent = (status: string, type = "refund.failed") =>
  ({
    id: "evt_f3607",
    type,
    account: undefined,
    data: { object: { id: "re_f3607", object: "refund", status, payment_intent: "pi_f3607", amount: 15000, currency: "usd", failure_reason: "insufficient_funds" } },
  }) as unknown as Stripe.Event;

const deps = (calls: { notified: unknown[] }) => ({
  retrieveCharge: async () => ({}) as Stripe.Charge,
  replayChargeRefunded: async () => undefined,
  guard: { findOrderByPaymentIntent: async () => ({ tenantId: "t_f3607", orderId: "o_f3607" }) },
  alert: async () => undefined,
  notifyCustomer: async (located: unknown, refund: Stripe.Refund) => { calls.notified.push({ located, status: refund.status }); },
});

test("a failed refund notifies the customer once with the order and the store", async () => {
  const calls = { notified: [] as unknown[] };
  const r = await processRefundUpdated(failedEvent("failed"), deps(calls) as never);
  assert.equal(r, "failure_recorded");
  assert.deepEqual(calls.notified, [{ located: { tenantId: "t_f3607", orderId: "o_f3607" }, status: "failed" }]);
});

test("a cancelled refund (charge.refund.updated) notifies too", async () => {
  const calls = { notified: [] as unknown[] };
  await processRefundUpdated(failedEvent("canceled", "charge.refund.updated"), deps(calls) as never);
  assert.equal(calls.notified.length, 1);
});

test("the correction e-mail says the refund did not go through and asks the customer to contact the store", () => {
  const { subject, html } = buildRefundFailedEmail({ orderId: "ord_abcdef12", customerEmail: "c@example.com", customerName: "Ali", tenantName: "Green Farm", currency: "usd", refundAmount: 150 });
  assert.match(subject, /could not be completed/);
  assert.match(html, /did not go through/);
  assert.match(html, /Green Farm/);
});
