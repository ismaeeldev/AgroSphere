// F-2425: the verification-mail limiter keeps working through a shared-store outage (memory fallback), so a new signup still gets its mail.
// The store is unreachable in this test (or absent), so the memory path is what decides; the third send for one account in the window is allowed, the fourth is not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkVerificationEmailRateLimit, VERIFY_EMAIL_MAX_PER_ACCOUNT } from "../../lib/email-verification-rate-limit";

test("verification mail is allowed during a store outage up to the per-account limit, then refused", async () => {
  const tenant = `t-f2425-${Date.now().toString(36)}`;
  const email = "farmer@example.test";
  for (let i = 0; i < VERIFY_EMAIL_MAX_PER_ACCOUNT; i++) {
    assert.equal(await checkVerificationEmailRateLimit(tenant, email, "203.0.113.7"), true, `send ${i + 1} allowed`);
  }
  assert.equal(await checkVerificationEmailRateLimit(tenant, email, "203.0.113.7"), false, "over the per-account limit");
});
