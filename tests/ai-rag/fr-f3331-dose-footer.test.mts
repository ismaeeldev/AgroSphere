// F-3331: an answer that states an amount gets the fixed label-check footer in code; other answers do not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { needsDoseFooter, DOSE_FOOTER } from "../../lib/ai/chat/dose-question";
test("amount answers need the footer, once", () => {
  for (const a of ["Use 2 ml/L of water.", "Mix 250 g per acre.", "Apply 1.5 litres per tank", "Take 3 grams"]) assert.equal(needsDoseFooter(a), true, a);
  assert.equal(needsDoseFooter("Use 2 ml/L." + DOSE_FOOTER), false);
});
test("non-amount answers do not", () => {
  for (const a of ["Our shop opens at 9.", "Spray in the evening and wait 7 days before harvest.", "Delivery takes 3 days."]) assert.equal(needsDoseFooter(a), false, a);
});
test("both pipelines append it", () => {
  const s = readFileSync(new URL("../../lib/ai/chat/service.ts", import.meta.url), "utf8");
  const a = readFileSync(new URL("../../lib/ai/tools/agent-service.ts", import.meta.url), "utf8");
  assert.ok(s.includes("needsDoseFooter(answer)") && a.includes("needsDoseFooter(answer)"));
});
