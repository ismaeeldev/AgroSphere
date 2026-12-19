// F-2755: a farmer's 12/15/18 L knapsack is offered and planned exactly. 0.5 acre, 2.5 L/acre, 100 L water/acre, 15 L tank:
// 50 L water -> 4 tanks (3 full + 5 L), 375 mL per full tank, last tank 125 mL in 5 L.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDosePlan, TANK_SIZES_LITERS, type PlanConfig } from "../../lib/dosage/plan";
const cfg: PlanConfig = {
  baseDoseValue: 2.5, baseDoseUnit: "liters", maxDoseValue: 5, packSizeValue: null, waterLitersPerAcre: 100, sprayCount: 1, sprayIntervalDays: null,
  preHarvestDays: null, reentryHours: null, maxApplicationsPerSeason: null, methods: ["foliar"], guidanceSource: "Label 2026", guidanceVerifiedAt: "2026-01-01",
};
test("preset list includes 12, 15 and 18 L", () => {
  for (const t of [12, 15, 18]) assert.ok((TANK_SIZES_LITERS as readonly number[]).includes(t));
});
test("15 L tank plan is exact", () => {
  const r = computeDosePlan({ config: cfg, cropMultiplier: 1, severityMultiplier: 1, areaText: "0.5", areaUnit: "acre", method: "foliar", tankLiters: 15 });
  assert.ok(r.ok);
  if (!r.ok) return;
  const t = r.tank!;
  assert.equal(t.liters, 15);
  assert.equal(t.tanks, 4);
  assert.equal(t.perTank.value + " " + t.perTank.unit, "375 mL");
  assert.equal(t.lastTank!.water, "5 L");
  assert.equal(t.lastTank!.amount.value + " " + t.lastTank!.amount.unit, "125 mL");
});
