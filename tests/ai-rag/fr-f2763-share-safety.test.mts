// F-2763: PPE, re-entry, season limit and restricted-use status go into the shared/printed plan text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { safetySummaryLines } from "../../lib/dosage/summary-safety";
test("PPE and re-entry appear", () => {
  const t = safetySummaryLines({ ppeNotes: "gloves, mask", reentryHours: 24, maxApplicationsPerSeason: 3, restrictedUse: true }).join("\n");
  assert.match(t, /gloves, mask/);
  assert.match(t, /24 hours/);
  assert.match(t, /at most 3 applications/);
  assert.match(t, /licensed applicator/);
});
test("nothing is added when the config has none", () => {
  assert.deepEqual(safetySummaryLines({ ppeNotes: " ", reentryHours: null, maxApplicationsPerSeason: null, restrictedUse: false }), []);
});
test("the calculator summary uses it", () => {
  const s = readFileSync(new URL("../../app/(storefront)/precision-dose/PrecisionDoseClient.tsx", import.meta.url), "utf8");
  assert.ok(s.includes("safetySummaryLines(config)"));
});
