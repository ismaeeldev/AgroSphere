// SD-104 regression: auth events land in AuditLog (platform scope tenantId null; tenant scope tenant-scoped), email masked, no raw secrets.
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withPlatformContext, withTenantContext } from "../../lib/auth-db";
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { writeAuthEvent } = await import("../../lib/audit/auth-events");
const sub = "a2aud" + Date.now().toString(36);
const id = await createTenant(sub, "standard", "A2 Auth Audit");
const email = `probe${Date.now()}@example.test`;
try {
  await writeAuthEvent({ event: "login_failed", scope: "platform", email });
  await writeAuthEvent({ event: "login_failed", scope: "tenant", tenantId: id, email });
  await writeAuthEvent({ event: "login_success", scope: "tenant", tenantId: id, email, userId: "u1", name: "Owner" });
  const t = await withTenantContext(id, (tx) => tx.auditLog.findMany({ where: { tenantId: id }, orderBy: { createdAt: "asc" } }));
  assert.deepEqual(t.map((r) => r.action), ["auth_login_failed", "auth_login_success"]);
  assert.ok(!JSON.stringify(t[0].metadata).includes(email), "email must be masked");
  const p = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "auth_login_failed", tenantId: null, actorNameSnapshot: { startsWith: "p***" } }, orderBy: { createdAt: "desc" }, take: 1 }));
  assert.equal(p.length, 1);
  console.log("PASS SD-104 auth audit events");
} finally { await purgeTenant(id); await prisma.$disconnect(); }
