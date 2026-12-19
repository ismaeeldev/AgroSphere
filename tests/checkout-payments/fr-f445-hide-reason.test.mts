// F-445: hiding a review needs a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewPatchSchema } from "../../lib/reviews/hide-reason";
test("reason required for hide only", () => {
  assert.equal(reviewPatchSchema.safeParse({ action: "hide" }).success, false);
  assert.equal(reviewPatchSchema.safeParse({ action: "hide", reason: "bogus" }).success, false);
  assert.equal(reviewPatchSchema.safeParse({ action: "hide", reason: "other" }).success, false);
  assert.equal(reviewPatchSchema.safeParse({ action: "hide", reason: "other", note: "  " }).success, false);
  assert.equal(reviewPatchSchema.safeParse({ action: "hide", reason: "other", note: "why" }).success, true);
  assert.equal(reviewPatchSchema.safeParse({ action: "hide", reason: "spam_or_fake" }).success, true);
  assert.equal(reviewPatchSchema.safeParse({ action: "restore" }).success, true);
});
