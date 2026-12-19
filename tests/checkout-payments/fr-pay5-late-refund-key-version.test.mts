// PAY-5: late-payment auto-refund idempotency generation advances hourly (see lib/payments/refund-retry-version.ts) and the handler uses it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lateRefundKeyVersion } from "../../lib/payments/refund-retry-version";
import { buildRefundIdempotencyKey } from "../../lib/payments/issue-refund";

const T0 = 1_800_000_000; // event.created (s)
test("same hour -> same generation (quick retries replay, no hammering)", () => {
  assert.equal(lateRefundKeyVersion(T0, (T0 + 5) * 1000), 0);
  assert.equal(lateRefundKeyVersion(T0, (T0 + 3599) * 1000), 0);
});
test("later hours get a new generation, so a cached Stripe failure is not replayed for 24h", () => {
  assert.equal(lateRefundKeyVersion(T0, (T0 + 3600) * 1000), 1);
  assert.equal(lateRefundKeyVersion(T0, (T0 + 7 * 3600 + 5) * 1000), 7);
  const k = (v: number) => buildRefundIdempotencyKey({ orderId: "o", amountMinor: 1000, refundedMinor: 0, initiatedBy: "system", paymentIntentId: "pi_1", keyVersion: v });
  assert.notEqual(k(0), k(1));
});
test("garbage / future / missing timestamps never produce a negative or NaN generation", () => {
  assert.equal(lateRefundKeyVersion(undefined), 0);
  assert.equal(lateRefundKeyVersion(Number.NaN), 0);
  assert.equal(lateRefundKeyVersion(T0 + 99999, T0 * 1000), 0);
  assert.equal(lateRefundKeyVersion(0, T0 * 1000), 720);
});
test("handleLatePayment passes the generation to issueRefund", () => {
  const s = readFileSync(new URL("../../lib/stripe/handlers/payment-confirmation.ts", import.meta.url), "utf8");
  assert.match(s, /keyVersion:\s*lateRefundKeyVersion\(event\.created\)/);
});
