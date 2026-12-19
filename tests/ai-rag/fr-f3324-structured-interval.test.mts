// F-3324: the safety interval comes from the store's structured fields only; a sentence in the description is never shown as the interval.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { structuredInterval } from "../../lib/diagnosis/followup/refine";

test("structured values are shown", () => {
  assert.equal(structuredInterval({ preHarvestDays: 7, reentryHours: 24 }), "Pre-harvest interval: 7 days. Re-entry: 24 hours.");
  assert.equal(structuredInterval({ preHarvestDays: null, reentryHours: 1 }), "Re-entry: 1 hour.");
});

test("no structured value means no interval (not a sentence from the description)", () => {
  assert.equal(structuredInterval({ preHarvestDays: null, reentryHours: null }), null);
  assert.equal(structuredInterval(null), null);
});

test("the follow-up no longer mines the description text", () => {
  const s = readFileSync(new URL("../../lib/diagnosis/followup/refine.ts", import.meta.url), "utf8");
  assert.ok(s.includes("safetyInterval: structuredInterval(cfg)"));
  assert.ok(!s.includes("safetyInterval: extractSafetyInterval("));
});
