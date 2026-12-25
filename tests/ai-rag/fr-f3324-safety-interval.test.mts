// F-3324: only a stated waiting time (a number and a unit, not negated) is shown as the product's safety interval.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractSafetyInterval } from "../../lib/diagnosis/followup/refine";

test("a negated sentence is not shown as the interval", () => {
  assert.equal(extractSafetyInterval("No waiting period is required for organic mulch."), null);
});

test("a PHI mention to avoid confusing products is not the interval", () => {
  assert.equal(extractSafetyInterval("Do not confuse with PHI of product B."), null);
});

test("a stated re-entry or PHI duration is shown", () => {
  assert.equal(extractSafetyInterval("Mix well. Re-entry 24 h after spray."), "Re-entry 24 h after spray.");
  assert.equal(extractSafetyInterval("Pre-harvest interval: 7 days."), "Pre-harvest interval: 7 days.");
});

test("a negated sentence before a real one is skipped", () => {
  assert.equal(extractSafetyInterval("No waiting period for mulch. PHI 14 days before harvest."), "PHI 14 days before harvest.");
});
