// PAY-13 (payment audit 2026-12): staff/customer money emails must be retry-safe. When an outbox job retries after a partial failure
// (one of N recipients failed) or after a send that succeeded but could not be marked sent, the recipients who already got the mail were
// mailed again (up to 8 attempts). Every send now carries a deterministic Resend idempotency key (content hash + recipient), which Resend dedupes for 24h.
import { test } from "node:test";
import assert from "node:assert/strict";
const { resend } = await import("../../lib/resend");
const { sendIndividually } = await import("../../lib/notifications/send-individually");
const { sendRefundEmail } = await import("../../lib/notifications/refunds-disputes");

const calls: { to: unknown; key: string | undefined }[] = [];
(resend.emails as unknown as { send: unknown }).send = async (p: { to: unknown }, o?: { idempotencyKey?: string }) => { calls.push({ to: p.to, key: o?.idempotencyKey }); return { data: { id: "x" }, error: null }; };

test("sendIndividually: same mail + same recipient => same key on retry; different recipient or content => different key; key length is legal", async () => {
  calls.length = 0;
  await sendIndividually(["a@x.com", "b@x.com"], "Dispute opened", "<p>order 1</p>", { idempotent: true });
  await sendIndividually(["a@x.com", "b@x.com"], "Dispute opened", "<p>order 1</p>", { idempotent: true });
  await sendIndividually(["a@x.com"], "Dispute opened", "<p>order 2</p>", { idempotent: true });
  const [a1, b1, a2, b2, a3] = calls.map((c) => c.key);
  assert.ok(a1 && b1 && a1 !== b1, "per-recipient keys");
  assert.equal(a1, a2); assert.equal(b1, b2);
  assert.notEqual(a1, a3, "different content must not be suppressed");
  assert.ok(calls.every((c) => (c.key ?? "").length > 0 && (c.key ?? "").length <= 256));
});

test("refund email carries an idempotency key that is stable across retries", async () => {
  calls.length = 0;
  const p = { orderId: "ord_pay13", customerEmail: "c@example.com", customerName: "C", tenantName: "T", currency: "USD", refundAmount: 5, totalRefunded: 5, orderTotal: 10, fullRefund: false, initiatedBy: "staff" } as never;
  await sendRefundEmail(p); await sendRefundEmail(p);
  assert.ok(calls[0].key && calls[0].key === calls[1].key);
});

test("default (non-retry) alerts carry NO key, so a legitimately repeated identical alert is never swallowed", async () => {
  calls.length = 0;
  await sendIndividually(["a@x.com"], "New contact message", "<p>hi</p>");
  assert.equal(calls[0].key, undefined);
});
test("refund-failed notices are keyed by the Stripe refund id: two different failed refunds of one amount both notify", async () => {
  const { sendRefundFailedEmail } = await import("../../lib/notifications/refunds-disputes");
  calls.length = 0;
  const base = { orderId: "ord_pay13b", customerEmail: "c@example.com", customerName: "C", tenantName: "T", currency: "USD", refundAmount: 5 };
  await sendRefundFailedEmail({ ...base, refundId: "re_1" } as never); await sendRefundFailedEmail({ ...base, refundId: "re_2" } as never); await sendRefundFailedEmail({ ...base, refundId: "re_1" } as never);
  assert.notEqual(calls[0].key, calls[1].key); assert.equal(calls[0].key, calls[2].key);
});
