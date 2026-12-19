// F-248: the Connect webhook handler, the return page and onboarding all invalidate the payment-readiness cache (no 30 s stale "not accepting payments").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("invalidation call sites", () => {
  const r = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.ok(r("../../lib/stripe/handlers/account-status.ts").includes("invalidatePaymentReadinessByAccount(accountId)"));
  assert.ok(r("../../lib/stripe/connect.ts").includes("invalidatePaymentReadiness(tenantId)"));
  assert.ok(r("../../app/(dashboard)/dashboard/billing/stripe/return/page.tsx").includes("invalidatePaymentReadiness(tenantId)"));
});
