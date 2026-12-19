// F-430: refunds need two-step verification for owner/admin/finance on real production (demo exempt); off elsewhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { refundMfaRequired, requireMfa } from "../../lib/guards/require-mfa";
const session = (roles: string[]) => ({ user: { id: "u1", tenantId: "t1", roles }, expires: "" }) as never;
test("when it applies", () => {
  assert.equal(refundMfaRequired({}), false, "local / CI");
  assert.equal(refundMfaRequired({ NODE_ENV: "production", VERCEL_ENV: "production" }), true, "real production");
  assert.equal(refundMfaRequired({ NODE_ENV: "production", VERCEL_ENV: "production", NEXT_PUBLIC_IS_STAGING: "true" }), false, "staging");
  assert.equal(refundMfaRequired({ NODE_ENV: "production", VERCEL_ENV: "production", REQUIRE_MFA_FOR_REFUNDS: "0" }), false, "explicit off");
  assert.equal(refundMfaRequired({ REQUIRE_MFA_FOR_REFUNDS: "1" }), true, "explicit on");
});
test("the guard", async () => {
  const prev = process.env.REQUIRE_MFA_FOR_REFUNDS;
  process.env.REQUIRE_MFA_FOR_REFUNDS = "1";
  try {
    for (const role of ["tenant_owner", "tenant_admin", "finance_manager"]) {
      await assert.rejects(() => requireMfa(session([role]), "dashboard-refund", false), (e: { type?: string }) => e.type === "mfa_required", role);
      await requireMfa(session([role]), "dashboard-refund", true); // enrolled: passes
    }
    await requireMfa(session(["order_manager"]), "dashboard-refund", false); // not a refund role: untouched
    process.env.REQUIRE_MFA_FOR_REFUNDS = "0";
    await requireMfa(session(["tenant_owner"]), "dashboard-refund", false); // switched off
  } finally { if (prev === undefined) delete process.env.REQUIRE_MFA_FOR_REFUNDS; else process.env.REQUIRE_MFA_FOR_REFUNDS = prev; }
});
test("the three money routes use the context", () => {
  for (const f of ["refund", "cancel-and-refund", "resolve-oversold"]) assert.ok(readFileSync(new URL(`../app/api/dashboard/orders/[id]/${f}/route.ts`, import.meta.url), "utf8").includes('"dashboard-refund"'), f);
});
