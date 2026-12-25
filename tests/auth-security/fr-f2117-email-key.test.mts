// F-2117: pure key rules for the same-mailbox coupon limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { customerEmailKey } from "../../lib/discounts/email-key";

test("customerEmailKey folds plus-tags, Gmail dots and googlemail.com", () => {
  assert.equal(customerEmailKey("Me+2@Gmail.com"), "me@gmail.com");
  assert.equal(customerEmailKey("m.e@googlemail.com"), "me@gmail.com");
  assert.equal(customerEmailKey("a.b+x@example.com"), "a.b@example.com", "dots kept outside Gmail");
  assert.equal(customerEmailKey(""), null);
  assert.equal(customerEmailKey(null), null);
  assert.equal(customerEmailKey("no-at-sign"), null);
});
