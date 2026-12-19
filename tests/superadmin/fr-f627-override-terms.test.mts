// F-627: an ON override needs a reason and an expiry (1..365 days); off/clear need neither.
import { test } from "node:test";
import assert from "node:assert/strict";
const { overrideTermsError } = await import("../../lib/platform-settings/flag-overrides");
const now = new Date("2026-06-01T00:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
test("terms", () => {
  assert.equal(overrideTermsError(false, {}, now), null);
  assert.equal(overrideTermsError(null, {}, now), null);
  assert.ok(overrideTermsError(true, { expiresAt: day(10) }, now), "reason required");
  assert.ok(overrideTermsError(true, { reason: "short", expiresAt: day(10) }, now), "reason too short");
  assert.ok(overrideTermsError(true, { reason: "pilot agreed with owner" }, now), "expiry required");
  assert.ok(overrideTermsError(true, { reason: "pilot agreed with owner", expiresAt: day(-1) }, now), "past expiry refused");
  assert.ok(overrideTermsError(true, { reason: "pilot agreed with owner", expiresAt: day(366) }, now), "too long refused");
  assert.equal(overrideTermsError(true, { reason: "pilot agreed with owner", expiresAt: day(30) }, now), null);
});
