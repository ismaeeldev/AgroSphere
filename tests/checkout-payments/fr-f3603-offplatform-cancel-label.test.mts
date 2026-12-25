// F-3603: a cancelled order that was paid off-platform (no PaymentIntent, but payment was confirmed before the cancel) must not read "Unpaid".
import { test } from "node:test";
import assert from "node:assert/strict";
import { derivePaymentStatus } from "../../lib/orders/transitions";

test("a staff-cancelled off-platform paid order is not labelled Unpaid", () => {
  assert.equal(derivePaymentStatus("cancelled", null, "staff", 400, true), "Paid (off-platform)");
});

test("a cancelled order that was never paid stays Unpaid", () => {
  assert.equal(derivePaymentStatus("cancelled", null, "staff", 400, false), "Unpaid");
  assert.equal(derivePaymentStatus("cancelled", null, "customer", 400), "Unpaid");
});

test("Stripe cancellations are unchanged", () => {
  assert.equal(derivePaymentStatus("cancelled", "pi_x", "customer", 400, true), "Refunded");
  assert.equal(derivePaymentStatus("cancelled", "pi_x", "staff", 400, true), "Paid");
});
