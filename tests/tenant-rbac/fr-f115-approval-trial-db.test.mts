// F-115: the approval/invite email states the trial end date and the grace-then-suspension rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { trialNoticeHtml } = await import("../../lib/notifications/tenant-applicant");
test("notice text", () => {
  const h = trialNoticeHtml(new Date("2026-12-05T10:00:00Z"), 7);
  assert.ok(h.includes("5 December 2026") && h.includes("grace period of 7 days") && h.includes("suspended") && h.includes("remind you"));
  assert.equal(trialNoticeHtml(null, 7), "", "grandfathered stores get no trial text");
});
test("invite email includes it", () => {
  const s = readFileSync(new URL("../../lib/notifications/tenant-applicant.ts", import.meta.url), "utf8");
  assert.ok(s.includes("trialNoticeHtml(trial?.trialEndsAt ?? null, graceDays)"));
});
