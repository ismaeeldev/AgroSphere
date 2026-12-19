// F-609: the admin update route refuses a downgrade of a subscription-billed tenant unless applyNow + reason are given.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("route gate (source) and UI handling", () => {
  const r = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/update/route.ts", import.meta.url), "utf8");
  const i = r.indexOf("downgrade_apply_now_required");
  assert.ok(i > 0 && i < r.indexOf("enforceStepUp(req"), "gate runs before any write");
  assert.ok(r.includes("existing.stripeSubscriptionId") && r.includes("input.applyNow !== true"));
  const u = readFileSync(new URL("../../components/platform/tenants/TenantEditCard.tsx", import.meta.url), "utf8");
  assert.ok(u.includes("downgrade_apply_now_required") && u.includes("body.applyNow = true"));
});
