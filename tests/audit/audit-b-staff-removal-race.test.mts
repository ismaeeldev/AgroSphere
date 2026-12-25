// Audit B-006 (real Neon): concurrent removals of the SAME staff member must decrement Tenant.staffSeatsUsed exactly once.
// Before the fix, 6 concurrent DELETEs all answered 200 and took the counter from 7 to 1 (confirmed live on the production build).
// Run: npx tsx --env-file=.env.local tests/audit/audit-b-staff-removal-race.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { installSessionStub, actAs, call, createTenant, purgeTenant } from "../helpers/r12i.mts";

const sub = `abr${Date.now().toString(36)}`;
describe("audit B-006 staff removal race", async () => {
  installSessionStub();
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const route = await import("../../app/api/dashboard/staff/[id]/route");
  let t = "";
  const ids: Record<string, string> = {};
  const mk = async (roles: string[], email: string) =>
    (await withTenantContext(t, async (tx) => tx.user.create({ data: { tenantId: t, roles: roles as never, name: email, email, passwordHash: await bcrypt.hash("x-Passw0rd-1", 4), emailVerified: new Date() }, select: { id: true } }))).id;
  before(async () => {
    t = await createTenant(sub, "standard", "ABR tenant");
    ids.owner = await mk(["tenant_owner"], `o@${sub}.example.test`);
    ids.om = await mk(["order_manager"], `om@${sub}.example.test`);
    ids.pm = await mk(["product_manager"], `pm@${sub}.example.test`);
    await prisma.tenant.update({ where: { id: t }, data: { staffSeatsUsed: 3 } });
  });
  after(async () => { if (t) await purgeTenant(t).catch(() => 0); await prisma.$disconnect(); });

  it("6 concurrent DELETEs of one member: exactly one 200, the rest 404, seat counter 3 -> 2", async () => {
    actAs({ id: ids.owner, tenantId: t, roles: ["tenant_owner"] });
    const results = await Promise.all(Array.from({ length: 6 }, () => call(route, { method: "DELETE", tenantId: t, subdomain: sub, params: { id: ids.om } })));
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 404, 404, 404, 404, 404]);
    assert.equal((await prisma.tenant.findUnique({ where: { id: t }, select: { staffSeatsUsed: true } }))?.staffSeatsUsed, 2);
  });
  it("a later repeat DELETE stays a 404 and leaves the counter alone", async () => {
    actAs({ id: ids.owner, tenantId: t, roles: ["tenant_owner"] });
    const r = await call(route, { method: "DELETE", tenantId: t, subdomain: sub, params: { id: ids.om } });
    assert.equal(r.status, 404);
    assert.equal((await prisma.tenant.findUnique({ where: { id: t }, select: { staffSeatsUsed: true } }))?.staffSeatsUsed, 2);
  });
});
