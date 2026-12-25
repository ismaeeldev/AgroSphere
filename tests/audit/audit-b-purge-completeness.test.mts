// Audit B-008 (real Neon): after the 30-day purge no table may keep customer PII for the tenant (SRS 2.2.3 / 4.10.2 / 5.15).
// A throwaway tenant gets an order-history customer (so the User row is anonymised, not deleted) with a saved address and a return request;
// it is soft-deleted + expired directly in the DB and hardDeleteTenant() (the nightly job's exported body) runs with Cloudinary stubbed.
// Run: npx tsx --env-file=.env.local tests/audit/audit-b-purge-completeness.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const sub = `abp${Date.now().toString(36)}`;
describe("audit B-008 tenant purge completeness", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { hardDeleteTenant, purgeDeps } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
  let t = "";
  before(async () => {
    purgeDeps.destroyAsset = async () => true;
    purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
    t = await createTenant(sub, "standard", "ABP tenant");
    await withTenantContext(t, async (tx) => {
      const c = await tx.user.create({ data: { tenantId: t, roles: ["customer"], name: "Real Customer", email: `cust@${sub}.example.test`, passwordHash: await bcrypt.hash("x-Passw0rd-1", 4), emailVerified: new Date() }, select: { id: true } });
      const o = await tx.order.create({ data: { tenantId: t, customerId: c.id, subtotal: 10, tax: 0, total: 10, applicationFeeAmount: 0, shippingAddress: { fullName: "Real Customer", phone: "+254700111222", line1: "1 Secret Street", city: "Nairobi", country: "Kenya" } }, select: { id: true } });
      await tx.customerAddress.create({ data: { tenantId: t, customerId: c.id, label: "home", fullName: "Real Customer", phone: "+254700111222", line1: "1 Secret Street", city: "Nairobi", country: "Kenya" } });
      await tx.orderNote.create({ data: { orderId: o.id, authorUserId: c.id, authorNameSnapshot: "Staff Person", body: "customer called, number +254700111222" } });
      await tx.returnRequest.create({ data: { tenantId: t, orderId: o.id, customerId: c.id, reason: "damaged", note: "call me on +254700111222" } });
    });
    await prisma.tenant.update({ where: { id: t }, data: { deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 864e5) } });
  });
  after(async () => { if (t) await purgeTenant(t).catch(() => 0); await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => 0); await prisma.$disconnect(); });

  it("purge succeeds and the anonymised customer keeps no saved address or free-text PII", async () => {
    const r = await hardDeleteTenant(t);
    assert.equal(r.result, "purged");
    const left = await withTenantContext(t, async (tx) => ({
      addresses: await tx.customerAddress.count({ where: { tenantId: t } }),
      orderNotes: await tx.orderNote.count({ where: { order: { tenantId: t } } }),
      returnNotes: await tx.returnRequest.findMany({ where: { tenantId: t }, select: { note: true, reason: true } }),
      users: await tx.user.findMany({ where: { tenantId: t }, select: { email: true, name: true, passwordHash: true } }),
    }));
    assert.equal(left.addresses, 0, "CustomerAddress rows (name, phone, street) survived the purge");
    assert.equal(left.orderNotes, 0, "staff order notes (author name + free text) survived the purge");
    for (const rr of left.returnNotes) assert.ok(!/254700111222/.test(rr.note), "free-text return note kept the customer's phone number");
    for (const u of left.users) { assert.match(u.email, /@deleted\.invalid$/); assert.equal(u.passwordHash, null); assert.equal(u.name, "Deleted user"); }
  });
});
