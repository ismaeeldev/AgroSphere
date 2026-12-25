// F-107: shared networks. The per-IP flood guard allows many applicants behind one address; the per-applicant budget stays the tight per-email bucket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const m = await import("../../lib/get-started-rate-limit");
test("per-IP guard is wide, per-email budget stays tight", () => {
  assert.equal(m.SUBMIT_PER_IP_PER_HOUR, 20);
  assert.equal(m.SUBMIT_PER_EMAIL_PER_HOUR, 3);
  assert.ok(m.SUBMIT_PER_IP_PER_HOUR >= 4 * m.SUBMIT_PER_EMAIL_PER_HOUR);
});
test("both buckets use the constants and the email bucket is case-insensitive", () => {
  const s = readFileSync(new URL("../../lib/get-started-rate-limit.ts", import.meta.url), "utf8");
  assert.ok(s.includes("limit: SUBMIT_PER_IP_PER_HOUR") && s.includes("limit: SUBMIT_PER_EMAIL_PER_HOUR") && s.includes("email.trim().toLowerCase()"));
});
