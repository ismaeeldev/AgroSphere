// F-2762: a supplied but invalid tank size is refused, not replaced by 16 L.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDosePlan, type PlanConfig } from "../../lib/dosage/plan";
const cfg: PlanConfig = {
  baseDoseValue: 2.5, baseDoseUnit: "liters", maxDoseValue: 5, packSizeValue: null, waterLitersPerAcre: 100, sprayCount: 1, sprayIntervalDays: null,
  preHarvestDays: null, reentryHours: null, maxApplicationsPerSeason: null, methods: ["foliar"], guidanceSource: "Label 2026", guidanceVerifiedAt: "2026-01-01",
};
const run = (tankLiters: number | null | undefined) => computeDosePlan({ config: cfg, cropMultiplier: 1, severityMultiplier: 1, areaText: "0.5", areaUnit: "acre", method: "foliar", tankLiters });
test("invalid tank sizes are refused", () => {
  for (const t of [0, -5, 6000, NaN, 16.55]) assert.equal(run(t).ok, false, String(t));
});
test("valid, null and undefined tank sizes still plan", () => {
  for (const t of [15, 16.5, null, undefined]) assert.equal(run(t).ok, true, String(t));
});
