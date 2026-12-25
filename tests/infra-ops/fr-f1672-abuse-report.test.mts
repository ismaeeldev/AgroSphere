// F-1672: a public /report page files an "[Abuse report]" ticket with a 48-hour first-response clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAbuseReport, abuseDeadline } from "../../lib/support/abuse-report.ts";
test("behaviour: detection and 48h clock", () => {
  assert.equal(isAbuseReport("[Abuse report] fake label"), true);
  assert.equal(isAbuseReport("  [abuse report] padded"), true);
  assert.equal(isAbuseReport("A question about pricing"), false);
  assert.equal(isAbuseReport("see [Abuse report] later"), false);
  const now = new Date("2026-11-27T10:00:00Z");
  assert.equal(abuseDeadline(now).toISOString(), "2026-11-29T10:00:00.000Z");
});
test("wiring", () => {
  const page = readFileSync(new URL("../../app/(marketing)/report/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes('topic="Abuse report"') && page.includes("ContactForm"));
  const api = readFileSync(new URL("../../app/api/contact/route.ts", import.meta.url), "utf8");
  assert.ok(api.includes("isAbuseReport(message)") && api.includes("abuseDeadline()") && api.includes("ABUSE REPORT from"));
  const nav = readFileSync(new URL("../../components/marketing/layout/nav-data.ts", import.meta.url), "utf8");
  assert.ok(nav.includes('"/report"'));
});
