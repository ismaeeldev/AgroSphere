// F-2758: a dose guidance sign-off expires after 12 months and must be verified again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isGuidanceVerified } from "../../lib/dosage/plan";

const base = { guidanceSource: "Label 2026 p.4", maxDoseValue: 5 };
const now = new Date("2026-11-27T00:00:00Z");

test("a sign-off within 12 months counts", () => {
  assert.equal(isGuidanceVerified({ ...base, guidanceVerifiedAt: "2026-02-01T00:00:00Z" }, now), true);
});

test("a sign-off older than 12 months does not count (13 months ago is refused)", () => {
  assert.equal(isGuidanceVerified({ ...base, guidanceVerifiedAt: "2025-10-01T00:00:00Z" }, now), false);
});

test("missing source, missing date or no label maximum still refuse", () => {
  assert.equal(isGuidanceVerified({ ...base, guidanceVerifiedAt: null }, now), false);
  assert.equal(isGuidanceVerified({ guidanceSource: " ", guidanceVerifiedAt: "2026-02-01", maxDoseValue: 5 }, now), false);
  assert.equal(isGuidanceVerified({ guidanceSource: "x", guidanceVerifiedAt: "2026-02-01", maxDoseValue: null }, now), false);
});
