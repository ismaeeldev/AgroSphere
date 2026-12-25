// F-2755: the farmer's own tank size (any 5-1000 L, one decimal) is accepted and planned exactly, not replaced by a preset.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidTankLiters, parseSavedInputs } from "../../lib/dosage/calc";
import { computeDosePlan, type PlanConfig } from "../../lib/dosage/plan";

const cfg: PlanConfig = {
  baseDoseValue: 2.5, baseDoseUnit: "liters", maxDoseValue: 5, packSizeValue: null, waterLitersPerAcre: 100, sprayCount: 1, sprayIntervalDays: null,
  preHarvestDays: null, reentryHours: null, maxApplicationsPerSeason: null, methods: ["foliar"], guidanceSource: "Label 2026", guidanceVerifiedAt: "2026-01-01",
};

test("valid custom sizes are accepted, out-of-range or over-precise sizes refused", () => {
  assert.equal(isValidTankLiters(14), true);
  assert.equal(isValidTankLiters(22.5), true);
  assert.equal(isValidTankLiters(4.9), false);
  assert.equal(isValidTankLiters(1000.1), false);
  assert.equal(isValidTankLiters(15.55), false);
  assert.equal(isValidTankLiters("15"), false);
  assert.equal(isValidTankLiters(Number.NaN), false);
});

test("saved inputs keep a custom tank size from the URL or local storage", () => {
  assert.equal(parseSavedInputs({ tank: 14 }).tank, 14);
  assert.equal(parseSavedInputs({ tank: 3 }).tank, undefined);
});

test("a 14 L custom tank gives the exact tank count for the store's water rate", () => {
  const r = computeDosePlan({ config: cfg, cropMultiplier: 1, severityMultiplier: 1, areaText: "0.5", areaUnit: "acre", method: "foliar", tankLiters: 14 });
  assert.ok(r.tank);
  assert.equal(r.tank!.liters, 14);
  assert.equal(r.tank!.tanks, 4);
});
