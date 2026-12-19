// F-1747: restricted-use products can only be active with a valid dealer licence on file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { restrictedLicenceProblem, LICENCE_REQUIRED_MESSAGE, LICENCE_EXPIRED_MESSAGE } from "../../lib/store-policies/dealer-licence";
test("licence rule", () => {
  const now = new Date("2026-06-15T00:00:00Z");
  assert.equal(restrictedLicenceProblem(null, null, now), LICENCE_REQUIRED_MESSAGE);
  assert.equal(restrictedLicenceProblem("   ", null, now), LICENCE_REQUIRED_MESSAGE);
  assert.equal(restrictedLicenceProblem("DL-123", "2026-06-14", now), LICENCE_EXPIRED_MESSAGE);
  assert.equal(restrictedLicenceProblem("DL-123", "2026-06-15", now), null, "valid through its last day");
  assert.equal(restrictedLicenceProblem("DL-123", null, now), null, "no expiry recorded: valid");
});
