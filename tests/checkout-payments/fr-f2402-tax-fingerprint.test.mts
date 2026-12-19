// F-2402: a corrected customer tax ID changes both the checkout fingerprint and the request body hash, so a retry is a new attempt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutFingerprint, requestBodyHash } from "../../lib/checkout/fingerprint";

test("the checkout fingerprint changes with the tax ID and ignores case and spacing", () => {
  const a = checkoutFingerprint("s", undefined, undefined, "27ABCDE1234F1Z5");
  const b = checkoutFingerprint("s", undefined, undefined, "27ABCDE1234F1Z6");
  assert.notEqual(a, b, "a corrected tax ID is a new attempt");
  assert.equal(a, checkoutFingerprint("s", undefined, undefined, " 27abcde1234f1z5 "), "case and spacing do not matter");
});

test("the request body hash changes with the tax ID", () => {
  const base = { shippingAddress: { line1: "x" }, customerTaxId: "27ABCDE1234F1Z5" };
  assert.notEqual(requestBodyHash(base), requestBodyHash({ ...base, customerTaxId: "27ABCDE1234F1Z6" }));
});
