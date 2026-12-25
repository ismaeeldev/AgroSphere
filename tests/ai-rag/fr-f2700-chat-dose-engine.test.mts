// F-2700 regression: the chatbot dose tool uses the SAME engine as the Precision Dose page, so it can never print a number the
// page would refuse or cap. Scenario from the fault: base 2 L/acre, label max 3 L/acre, crop 1.5, severe 2.0, 1 acre.
// Run: npx tsx tests/ai-rag/fr-f2700-chat-dose-engine.test.mts
import { readFileSync } from "node:fs";
import { computeDosePlan, type PlanConfig } from "../../lib/dosage/plan";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const base: PlanConfig = {
  baseDoseValue: 2, baseDoseUnit: "liters", maxDoseValue: 3, packSizeValue: null, waterLitersPerAcre: 200, sprayCount: 1, sprayIntervalDays: null,
  preHarvestDays: null, reentryHours: null, maxApplicationsPerSeason: null, methods: ["foliar"], guidanceSource: null, guidanceVerifiedAt: null,
};
const input = { cropMultiplier: 1.5, severityMultiplier: 2, areaText: "1", areaUnit: "acre" as const, method: "foliar" as const };

const unverified = computeDosePlan({ ...input, config: base });
check("unverified guidance is REFUSED (the old tool printed 6 L)", unverified.ok === false);

const verified = computeDosePlan({ ...input, config: { ...base, guidanceSource: "Label 2026", guidanceVerifiedAt: "2026-01-01" } });
check("verified guidance gives a plan", verified.ok === true);
check("the dose is capped at the label maximum, not 6 L", verified.ok && verified.cappedAtLabel === true);
check("headline does not read as 6 L", verified.ok && !/^6\b/.test(verified.headline));

const tool = readFileSync("lib/ai/tools/definitions.ts", "utf8");
check("the chat tool calls the shared server engine", tool.includes("computeServerDosePlan("));
check("the chat tool no longer uses the old float formula", !tool.includes("computeRequiredQuantity"));
check("a refusal is returned to the model verbatim", tool.includes("if (!plan.ok) return { ok: false, error: plan.message };"));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
