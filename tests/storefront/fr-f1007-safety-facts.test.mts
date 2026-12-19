// F-1007: PHI / REI show on the product page only for verified guidance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { safetyFactsFrom } from "../../lib/dosage/safety-facts";
const ok = { preHarvestDays: 7, reentryHours: 12, guidanceSource: "Label 2026", guidanceVerifiedAt: new Date("2026-01-01"), maxDoseValue: 3 };
test("verified guidance yields the facts", () => {
  assert.deepEqual(safetyFactsFrom(ok), { preHarvestDays: 7, reentryHours: 12, source: "Label 2026" });
  assert.deepEqual(safetyFactsFrom({ ...ok, reentryHours: null }), { preHarvestDays: 7, reentryHours: null, source: "Label 2026" });
});
test("unverified, sourceless, no-max or interval-less configs yield nothing", () => {
  assert.equal(safetyFactsFrom({ ...ok, guidanceVerifiedAt: null }), null);
  assert.equal(safetyFactsFrom({ ...ok, guidanceSource: "  " }), null);
  assert.equal(safetyFactsFrom({ ...ok, maxDoseValue: null }), null);
  assert.equal(safetyFactsFrom({ ...ok, preHarvestDays: null, reentryHours: null }), null);
});
test("the product page renders the section from the verified config", () => {
  const p = readFileSync(new URL("../../app/(storefront)/products/[id]/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes("safetyFactsFrom(doseConfigured)") && p.includes("Pre-harvest interval") && p.includes("Re-entry interval"));
});
