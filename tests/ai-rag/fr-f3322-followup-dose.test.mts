// F-3322: the follow-up dose uses the same two rules as the calculator: verified guidance only, never above the label maximum.
import { test } from "node:test";
import assert from "node:assert/strict";
import { followupDose } from "../../lib/diagnosis/followup/refine";
const ok = { baseDoseValue: 2, baseDoseUnit: "liters", maxDoseValue: 10, guidanceSource: "Label 2026", guidanceVerifiedAt: new Date("2026-01-01") };
test("verified guidance: base x severity", () => {
  assert.deepEqual(followupDose(ok, 2), { text: "4 L per acre", capped: false });
});
test("never above the label maximum", () => {
  const r = followupDose({ ...ok, maxDoseValue: 3 }, 2);
  assert.equal(r?.text, "3 L per acre");
  assert.equal(r?.capped, true);
});
test("unverified or missing guidance gives no figure", () => {
  assert.equal(followupDose({ ...ok, guidanceVerifiedAt: null }, 2), null);
  assert.equal(followupDose({ ...ok, maxDoseValue: null }, 2), null);
  assert.equal(followupDose({ ...ok, guidanceSource: " " }, 2), null);
  assert.equal(followupDose(null, 2), null);
});
