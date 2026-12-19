// Guards for the sign-up flow fixes found by the live walkthrough (static: the live behaviour was verified against the running app).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const start = read("app/(marketing)/get-started/page.tsx"), status = read("app/(marketing)/get-started/status/page.tsx"), wiz = read("components/marketing/SignupWizard.tsx");

test("an invalid email-confirmation link is explained on /get-started (confirm=invalid)", () => {
  assert.ok(start.includes('params.confirm === "invalid"') && /invalid or has expired/.test(start));
});
test("a confirmed email is acknowledged on the status page (confirmed=1)", () => {
  assert.ok(status.includes('confirmed === "1"') && /email address is confirmed/.test(status));
});
test("the resume-by-email form exists, is shown only without a draft, and calls the real endpoint", () => {
  assert.ok(start.includes("{!draft && <ResumeDraftForm />}"));
  assert.ok(read("components/marketing/ResumeDraftForm.tsx").includes("/api/get-started/resend-draft-link"));
});
test("the emailed resume link uses the right scheme (http locally, https in production), not a hard-coded https", () => {
  const r = read("app/api/get-started/resend-draft-link/route.ts");
  assert.ok(r.includes("schemeFor(ROOT_DOMAIN)") && !r.includes("`https://${ROOT_DOMAIN}/get-started?draftToken"));
});
test("a withdrawn application is shown as Withdrawn, not as a rejection", () => {
  assert.ok(status.includes("WITHDRAWN_REASON") && /You withdrew this application/.test(status));
});
test("the wizard resumes at the first incomplete step and focuses the first invalid field", () => {
  assert.ok(wiz.includes("resolveStep(TOTAL_STEPS, merged)"));
  assert.ok(/firstBad/.test(wiz) && /\.focus\(\)/.test(wiz));
});
test("the withdraw confirmation puts focus on the safe option", () => {
  assert.ok(/autoFocus[\s\S]*?>Keep it</.test(read("components/marketing/WithdrawApplicationButton.tsx")));
});
