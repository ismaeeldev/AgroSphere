// F-602: manual suspension and reactivation email the owner (reason, how to appeal / back online), escaped, best effort.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { suspensionNoticeEmail, reactivationNoticeEmail } = await import("../../lib/notifications/tenant-status-notices");
test("suspension email states the reason and the way to appeal", () => {
  const a = suspensionNoticeEmail({ tenantName: "Green <Farm>", reason: "policy_violation", detail: "Selling a banned product <b>", contact: "help@agrosphere.test" });
  assert.ok(a.html.includes("breaks the AgroSphere terms") && a.html.includes("Selling a banned product &lt;b&gt;") && a.html.includes("help@agrosphere.test") && a.html.includes("Green &lt;Farm&gt;"));
  const o = suspensionNoticeEmail({ tenantName: "G", reason: "other", detail: "Chargeback pattern", contact: null });
  assert.ok(o.html.includes("for this reason: Chargeback pattern") && !o.html.includes("or write to"));
  const b = suspensionNoticeEmail({ tenantName: "G", reason: "billing", detail: null, contact: null });
  assert.ok(b.html.includes("billing problem"));
  assert.ok(reactivationNoticeEmail({ tenantName: "G" }).subject.includes("back online"));
});
test("routes send them after the state change and never undo it", () => {
  const s = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/suspend/route.ts", import.meta.url), "utf8");
  const r = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/reactivate/route.ts", import.meta.url), "utf8");
  assert.ok(s.includes("sendSuspensionNotice(") && s.includes(".catch(") && s.indexOf("sendSuspensionNotice(") > s.indexOf("invalidateTenantCache(existing"));
  assert.ok(r.includes("sendReactivationNotice(") && r.includes(".catch("));
});
