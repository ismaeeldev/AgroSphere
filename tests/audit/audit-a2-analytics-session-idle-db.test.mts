// DEC-3 regression: dormant-tenant "login in window" uses each session's OWN idle window (expires - idleTimeoutSeconds), not a fixed 30 d.
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { getDormantTenantIds } = await import("../../lib/platform-analytics-db");
const sub = "a2idle" + Date.now().toString(36);
const id = await createTenant(sub, "standard", "A2 Idle Test");
const now = Date.now();
const mk = async (tag: string, expires: Date, idle: number | null) => {
  const u = await withTenantContext(id, (tx) => tx.user.create({ data: { tenantId: id, roles: ["tenant_owner"], name: tag, email: `${tag}@${sub}.example.test`, emailVerified: new Date() }, select: { id: true } }));
  await prisma.session.create({ data: { sessionToken: `a2idle-${tag}-${now}`, userId: u.id, expires, ...(idle === null ? {} : { idleTimeoutSeconds: idle }) } });
  return u.id;
};
try {
  await prisma.tenant.update({ where: { id }, data: { stripeOnboardingComplete: true, createdAt: new Date(now - 90 * 86400_000) } });
  // No session at all: dormant.
  assert.ok((await getDormantTenantIds(0, 30)).includes(id));
  // Short-idle (30 min) session active 20 min ago: expires = +10 min. Old fixed -30d derivation would have called this "31 d ago" -> dormant.
  const a = await mk("short", new Date(now + 10 * 60_000), 1800);
  assert.ok(!(await getDormantTenantIds(0, 30)).includes(id), "recent short-idle session must count as a login");
  await prisma.session.deleteMany({ where: { userId: a } });
  // Short-idle session last active 31 days ago: dormant.
  await mk("old", new Date(now - 31 * 86400_000 + 1800_000), 1800);
  assert.ok((await getDormantTenantIds(0, 30)).includes(id), "31-day-old activity must not count");
  console.log("PASS analytics per-session idle derivation");
} finally { await prisma.session.deleteMany({ where: { sessionToken: { startsWith: "a2idle-" } } }); await purgeTenant(id); await prisma.$disconnect(); }
