// F-107: the application submit limiter is applied only after the draft, terms and field validation, so a 400 never costs the applicant budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("order", () => {
  const s = readFileSync(new URL("../../app/api/get-started/submit/route.ts", import.meta.url), "utf8");
  const rl = s.indexOf("checkApplicationSubmitRateLimit(");
  for (const marker of ["acceptedTerms !== true", "Please complete all required fields", "submitSchema.safeParse"]) assert.ok(s.indexOf(marker) > 0 && s.indexOf(marker) < rl, marker);
});
test("rule-invalid subdomain is refused before the budget is spent", () => {
  const s = readFileSync(new URL("../../app/api/get-started/submit/route.ts", import.meta.url), "utf8");
  assert.ok(s.indexOf("subdomainRuleError(subdomain)") < s.indexOf("checkApplicationSubmitRateLimit("));
});
