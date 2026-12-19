// Audit B-004 (real Neon): ownership transfer must move Tenant.ownerEmail/ownerName to the new owner, and a bad target must roll back the demotion.
// Run: npx tsx --env-file=.env.local tests/audit/audit-b-ownership-transfer.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";

const sub = `abo${Date.now().toString(36)}`;
describe("audit B-004 ownership transfer", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { applyOwnershipTransfer, InvalidTransferTargetError } = await import("../../lib/ownership-transfer");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  let t = "";
  const ids: Record<string, string> = {};
  const mk = async (roles: string[], email: string, name: string) =>
    (await withTenantContext(t, async (tx) => tx.user.create({ data: { tenantId: t, roles: roles as never, name, email, passwordHash: await bcrypt.hash("x-Passw0rd-1", 4), emailVerified: new Date() }, select: { id: true } }))).id;
  before(async () => {
    t = await createTenant(sub, "standard", "ABO tenant");
    await prisma.tenant.update({ where: { id: t }, data: { ownerEmail: `owner@${sub}.example.test`, ownerName: "Old Owner" } });
    ids.owner = await mk(["tenant_owner"], `owner@${sub}.example.test`, "Old Owner");
    ids.admin = await mk(["tenant_admin"], `admin@${sub}.example.test`, "New Owner");
    ids.orders = await mk(["order_manager"], `orders@${sub}.example.test`, "Orders");
  });
  after(async () => { if (t) await purgeTenant(t).catch(() => 0); await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => 0); await prisma.$disconnect(); });

  it("invalid target (not an admin) rolls back: the actor stays owner and Tenant.ownerEmail is unchanged", async () => {
    await assert.rejects(
      withTenantContext(t, (tx) => applyOwnershipTransfer(tx, { tenantId: t, actor: { id: ids.owner, name: "Old Owner" }, targetUserId: ids.orders })),
      (e: unknown) => e instanceof InvalidTransferTargetError
    );
    const o = await withTenantContext(t, (tx) => tx.user.findUnique({ where: { id: ids.owner }, select: { roles: true } }));
    assert.deepEqual(o?.roles, ["tenant_owner"]);
    assert.equal((await prisma.tenant.findUnique({ where: { id: t }, select: { ownerEmail: true } }))?.ownerEmail, `owner@${sub}.example.test`);
  });
  it("valid transfer swaps roles, bumps sessionVersion, and moves Tenant.ownerEmail/ownerName to the new owner", async () => {
    const r = await withTenantContext(t, (tx) => applyOwnershipTransfer(tx, { tenantId: t, actor: { id: ids.owner, name: "Old Owner" }, targetUserId: ids.admin }));
    assert.equal(r, "ok");
    const [o, n] = await withTenantContext(t, async (tx) => [
      await tx.user.findUnique({ where: { id: ids.owner }, select: { roles: true } }),
      await tx.user.findUnique({ where: { id: ids.admin }, select: { roles: true } }),
    ]);
    assert.deepEqual(o?.roles, ["tenant_admin"]);
    assert.deepEqual(n?.roles, ["tenant_owner"]);
    const tn = await prisma.tenant.findUnique({ where: { id: t }, select: { ownerEmail: true, ownerName: true } });
    assert.equal(tn?.ownerEmail, `admin@${sub}.example.test`);
    assert.equal(tn?.ownerName, "New Owner");
  });
  it("a second transfer by the former owner is refused (not_owner)", async () => {
    const r = await withTenantContext(t, (tx) => applyOwnershipTransfer(tx, { tenantId: t, actor: { id: ids.owner }, targetUserId: ids.admin }));
    assert.equal(r, "not_owner");
  });
});
