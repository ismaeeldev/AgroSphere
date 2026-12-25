// F-2719: phone numbers, national ids and e-mail addresses are masked before the chat stores or sends them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { redactPersonalDetails } from "../../lib/ai/chat/redact";

test("phone numbers and national ids are masked", () => {
  assert.equal(redactPersonalDetails("call me on 0300-1234567"), "call me on [number removed]");
  assert.equal(redactPersonalDetails("my CNIC 35202-1234567-1 order"), "my CNIC [number removed] order");
  assert.equal(redactPersonalDetails("+92 300 1234567 please"), "[number removed] please");
});

test("e-mail addresses are masked", () => {
  assert.equal(redactPersonalDetails("write to farmer.ali@example.com"), "write to [email removed]");
});

test("agronomic quantities are kept", () => {
  const q = "Apply 2.5 litres per acre on 12 acres, 50 kg bags, 14 days before harvest";
  assert.equal(redactPersonalDetails(q), q);
});
