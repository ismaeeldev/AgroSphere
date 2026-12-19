// F-433: staff "sign out other devices": keeps the current session row, deletes the rest, bumps sessionVersion, audited.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUDIT_ACTIONS } from "../../lib/audit-actions";
import { AUDIT_ACTION_LABELS } from "../../lib/audit/action-labels";
test("route shape", () => {
  const s = readFileSync(new URL("../../app/api/dashboard/account/sign-out-others/route.ts", import.meta.url), "utf8");
  assert.ok(s.includes("guardSelfServiceRoute") && s.includes("withCsrfCheck"));
  assert.ok(s.includes("sessionToken: { not: currentHash }") && s.includes("sessionVersion: { increment: 1 }") && s.includes("sessionVersionAtCreation"));
  assert.ok(s.includes("ACCOUNT_SESSIONS_REVOKED"));
  assert.equal(AUDIT_ACTIONS.ACCOUNT_SESSIONS_REVOKED, "account_sessions_revoked");
  assert.ok(AUDIT_ACTION_LABELS.account_sessions_revoked);
});
