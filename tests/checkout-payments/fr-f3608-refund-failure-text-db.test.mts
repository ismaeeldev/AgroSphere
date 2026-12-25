// F-3608: a known Stripe refund failure code gets actionable staff text; an unknown one gets the generic text. Raw Stripe codes never appear in the text.
import { test } from "node:test";
import assert from "node:assert/strict";
const { refundFailureMessage, REFUND_FAILURE_DEFAULT } = await import("../../lib/payments/issue-refund");

test("balance_insufficient explains the top-up or the wait", () => {
  const m = refundFailureMessage("balance_insufficient");
  assert.match(m, /balance is too low/);
  assert.match(m, /Top up the Stripe balance or wait/);
  assert.ok(!m.includes("balance_insufficient"));
});

test("charge_disputed points to the dispute", () => {
  assert.match(refundFailureMessage("charge_disputed"), /under a dispute/);
});

test("unknown or missing codes keep the generic text", () => {
  assert.equal(refundFailureMessage("some_new_code"), REFUND_FAILURE_DEFAULT);
  assert.equal(refundFailureMessage(null), REFUND_FAILURE_DEFAULT);
});
