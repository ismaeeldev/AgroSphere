// F-615: impersonation refuses pending/rejected applications and soft-deleted stores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const s = readFileSync(new URL("../../app/api/super-admin/tenants/[id]/impersonate/route.ts", import.meta.url), "utf8");
test("refuses non-store targets", () => {
  assert.ok(s.includes("tenant_not_impersonable"));
  assert.ok(s.includes('tenant.status === "pending"') && s.includes('"rejected"') && s.includes("tenant.deletedAt"));
});
