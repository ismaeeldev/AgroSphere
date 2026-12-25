// F-613: resend-invite is rate limited per tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("rate limit present before any work", () => {
  const s = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/resend-invite/route.ts", import.meta.url), "utf8");
  const l = s.indexOf("ratelimit:resend-invite");
  assert.ok(l > 0 && l < s.indexOf("sendTenantInviteEmail(", l));
  assert.ok(/limit:\s*5/.test(s));
});
