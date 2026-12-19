// F-614: the owner's tenant context can read its own impersonation sessions, and not another tenant's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("tenant sees only its own support sessions", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { listTenantImpersonations, impersonationDurationLabel } = await import("../../lib/impersonation-history");
  const run = Date.now().toString(36);
  const a = await createTenant(`f614a-${run}`, "standard", `F614 a ${run}`);
  const b = await createTenant(`f614b-${run}`, "standard", `F614 b ${run}`);
  try {
    const admin = await prisma.user.findFirst({ where: { tenantId: null }, select: { id: true } });
    if (!admin) return; // no platform admin in this database: nothing to attach a session to
    const now = Date.now();
    await withPlatformContext(async (tx) => {
      await tx.impersonationSession.create({ data: { adminUserId: admin.id, tenantId: a, reason: "f614 test A", startedAt: new Date(now - 3_600_000), endedAt: new Date(now - 3_000_000), expiresAt: new Date(now - 1_800_000) } });
      await tx.impersonationSession.create({ data: { adminUserId: admin.id, tenantId: b, reason: "f614 test B", expiresAt: new Date(now + 1_800_000) } });
    });
    const rows = await listTenantImpersonations(a);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reason, "f614 test A");
    assert.equal(impersonationDurationLabel(rows[0]), "10 min");
    assert.equal(impersonationDurationLabel({ startedAt: new Date(), endedAt: null, expiresAt: new Date(now + 60_000) }), "In progress");
  } finally {
    await withPlatformContext((tx) => tx.impersonationSession.deleteMany({ where: { tenantId: { in: [a, b] } } })).catch(() => 0);
    await purgeTenant(a).catch(() => 0);
    await purgeTenant(b).catch(() => 0);
  }
});
