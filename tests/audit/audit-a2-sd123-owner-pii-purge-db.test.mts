// SD-123 regression (real Neon): hard delete nulls owner PII on the Tenant row, scrubs the owner email from audit metadata,
// closes the Connect account + deletes the Stripe customer (stubbed Stripe), clears the stored ids; a failing close is audited and keeps ids for retry.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const sub = `a2p${Date.now().toString(36)}`;
describe("A2 SD-123 owner PII purge + Stripe close", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { hardDeleteTenant, purgeDeps, closeTenantStripeObjects } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
  const { encryptAccountId } = await import("../../lib/stripe/connect-account-crypto");
  let t = "";
  const closed: string[] = [];
  const ownerEmail = `owner@${sub}.example.test`;
  before(async () => {
    purgeDeps.destroyAsset = async () => true;
    purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
    purgeDeps.closeConnectAccount = async (a) => { closed.push("acct:" + a); };
    purgeDeps.deleteStripeCustomer = async (c) => { closed.push("cus:" + c); };
    t = await createTenant(sub, "standard", "A2P tenant");
    await prisma.tenant.update({ where: { id: t }, data: { ownerName: "Real Owner", ownerEmail, businessRegistrationNumber: "REG-123", rejectionReason: "contact " + ownerEmail, stripeConnectAccountId: encryptAccountId("acct_A2PURGE"), stripeCustomerId: "cus_A2PURGE" + Date.now(), deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 864e5) } });
    await withTenantContext(t, (tx) => tx.auditLog.create({ data: { actorNameSnapshot: "x", tenantId: t, action: "tenant_edited", targetType: "Tenant", targetId: t, metadata: { email: ownerEmail, note: "kept" } } }));
  });
  after(async () => { if (t) await purgeTenant(t).catch(() => 0); await prisma.$disconnect(); });

  it("purges owner PII, closes Stripe objects", async () => {
    const r = await hardDeleteTenant(t);
    assert.equal(r.result, "purged");
    const row = await prisma.tenant.findUniqueOrThrow({ where: { id: t } });
    assert.equal(row.ownerEmail, null); assert.equal(row.ownerName, null); assert.equal(row.businessRegistrationNumber, null); assert.equal(row.rejectionReason, null);
    assert.equal(row.stripeConnectAccountId, null); assert.equal(row.stripeCustomerId, null);
    assert.ok(closed.includes("acct:acct_A2PURGE") && closed.some((c) => c.startsWith("cus:")));
    const audit = await withTenantContext(t, (tx) => tx.auditLog.findMany({ where: { tenantId: t } }));
    assert.ok(!JSON.stringify(audit.map((a) => a.metadata)).includes(ownerEmail), "owner email must be scrubbed from audit metadata");
    assert.ok(audit.some((a) => a.action === "tenant_stripe_objects_closed"));
  });
  it("a failing close keeps ids and audits the failure", async () => {
    purgeDeps.closeConnectAccount = async () => { throw new Error("stripe down"); };
    await prisma.tenant.update({ where: { id: t }, data: { stripeConnectAccountId: encryptAccountId("acct_A2FAIL") } });
    assert.equal(await closeTenantStripeObjects(t, (await prisma.tenant.findUniqueOrThrow({ where: { id: t } })).stripeConnectAccountId, null), false);
    assert.ok((await prisma.tenant.findUniqueOrThrow({ where: { id: t } })).stripeConnectAccountId);
    assert.ok((await withTenantContext(t, (tx) => tx.auditLog.count({ where: { tenantId: t, action: "tenant_stripe_close_failed" } }))) >= 1);
  });
});
