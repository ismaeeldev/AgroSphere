// F-2737: 0.70-0.849 is "Possible match", not "Moderate confidence"; only 0.85+ is "High confidence".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { confidenceLabel } from "../../lib/diagnosis/config";
test("bands", () => {
  assert.equal(confidenceLabel(0.71), "Possible match");
  assert.equal(confidenceLabel(0.849), "Possible match");
  assert.equal(confidenceLabel(0.85), "High confidence");
});
test("the result card warns on a possible match", () => {
  const s = readFileSync(new URL("../../components/storefront/diagnose/DiagnoseResult.tsx", import.meta.url), "utf8");
  assert.ok(s.includes('label === "Possible match"') && s.includes("check with a field officer"));
});
