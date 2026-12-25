// F-707: per-tenant daily send cap on the shared sending domain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { tenantEmailDailyCap } = await import("../../lib/resend");
test("cap parsing", () => {
  assert.equal(tenantEmailDailyCap(undefined), 2000);
  assert.equal(tenantEmailDailyCap("abc"), 2000);
  assert.equal(tenantEmailDailyCap("10"), 50, "floor");
  assert.equal(tenantEmailDailyCap("999999999"), 100_000, "ceiling");
  assert.equal(tenantEmailDailyCap("500"), 500);
});
test("the cap runs for tenant-scoped sends, before the provider call, and fails open on Redis errors", () => {
  const s = readFileSync(new URL("../../lib/resend.ts", import.meta.url), "utf8");
  const cap = s.indexOf("ratelimit:tenant-email");
  assert.ok(cap > 0 && cap < s.indexOf("return originalSend(payload, options)"));
  assert.ok(s.includes('onError: "open"') && s.includes("rate_limit_exceeded"));
});
