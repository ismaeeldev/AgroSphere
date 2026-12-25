// F-630: a failed owner-invite email raises a critical bell notification linking to the tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildNotifications } from "../../lib/platform-notifications-core";
test("invite_failed notification", () => {
  const base = { tickets: [], pending: [], jobs: null, chainBrokenAt: null };
  assert.equal(buildNotifications(base).length, 0);
  const out = buildNotifications({ ...base, inviteFailed: [{ id: "t1", name: "Acme" }] });
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "invite_failed");
  assert.equal(out[0].severity, "critical");
  assert.ok(out[0].href.endsWith("/super-admin/tenants/t1") && out[0].detail.includes("Acme"));
});
