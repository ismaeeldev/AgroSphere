// F-114: the privacy notice (draft saving, 14-day deletion, link to the policy) is shown on step 1, before any personal data is typed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("notice on step 1", () => {
  const s = readFileSync(new URL("../../components/marketing/SignupWizard.tsx", import.meta.url), "utf8");
  const i = s.indexOf('data-testid="signup-privacy-notice"');
  assert.ok(i > 0 && s.indexOf("{step === 1 && <StepCompany", i) > i && s.includes("deleted after 14 days") && s.includes('href="/privacy"'));
});
