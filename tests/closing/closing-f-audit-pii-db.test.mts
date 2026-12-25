// Closing pass F item 4 (real Neon, throwaway tenants, purged): AuditLog pseudonymisation on customer erasure and tenant purge, Officer purge.
// Run: npx tsx --env-file=.env.local tests/closing/closing-f-audit-pii-db.test.mts
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { hardDeleteTenant, purgeDeps } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
const { eraseCustomerIdentityTx } = await import("../../lib/profile/delete-account");
const { pseudonymizeAuditLog } = await import("../../lib/audit/pseudonymize");
const OPTS = { timeout: 120_000, maxWait: 30_000 };

let failures = 0;
const check = async (n: string, f: () => Promise<void>) => { try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 12).join(" | ")); } };

purgeDeps.destroyAsset = async () => true;
purgeDeps.purgeAssets = async (id) => ({ tenantId: id, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] });
purgeDeps.cancelSubscription = async () => undefined;

const sub = `cfa${Date.now().toString(36)}`;
const sub2 = `cfb${Date.now().toString(36)}`;
const T = await createTenant(sub, "standard", "CF audit");
const T2 = await createTenant(sub2, "standard", "CF audit other");
const tenants = [T, T2];
let officerA = "", officerShared = "";
try {
  const ids = await withTenantContext(T, async (tx) => {
    const staff = await tx.user.create({ data: { tenantId: T, roles: ["tenant_owner"], name: "Owner Person", email: `owner@${sub}.example.test`, passwordHash: "x" }, select: { id: true } });
    const cust = await tx.user.create({ data: { tenantId: T, roles: ["customer"], name: "Real Customer", email: `cust@${sub}.example.test`, passwordHash: "x" }, select: { id: true } });
    const other = await tx.user.create({ data: { tenantId: T, roles: ["customer"], name: "Other Customer", email: `other@${sub}.example.test`, passwordHash: "x" }, select: { id: true } });
    const mk = (actorUserId: string | null, name: string, action: string, targetType: string, targetId: string, metadata: object) =>
      tx.auditLog.create({ data: { tenantId: T, actorUserId, actorNameSnapshot: name, action, targetType, targetId, metadata } });
    await mk(staff.id, "Owner Person", "product_updated", "Product", "p1", { name: "Owner Person", note: `by owner@${sub}.example.test`, productId: "p1" });
    await mk("plat_staff_1", "Platform Staffer", "tenant_approved", "Tenant", T, { ownerEmail: `owner@${sub}.example.test`, plan: "standard" });
    await mk(staff.id, "Owner Person", "customer_updated", "User", cust.id, { email: `cust@${sub}.example.test`, count: 3 });
    await mk(staff.id, "Owner Person", "customer_updated", "User", other.id, { email: `other@${sub}.example.test` });
    return { staff: staff.id, cust: cust.id, other: other.id };
  }, OPTS);
  // platform-level (null tenant) row about the tenant, actor platform staff
  await withTenantContext(T, async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.is_platform_context', 'true', true)`;
    await tx.auditLog.create({ data: { tenantId: null, actorUserId: "plat_staff_1", actorNameSnapshot: "Platform Staffer", action: "tenant_deleted", targetType: "Tenant", targetId: T, metadata: { storeName: "CF audit", ownerEmail: `owner@${sub}.example.test` } } });
  }, OPTS);

  const rows = (tid: string) => withTenantContext(T, async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.is_platform_context', 'true', true)`;
    return tx.auditLog.findMany({ where: { OR: [{ tenantId: tid }, { targetId: tid, targetType: "Tenant" }] }, orderBy: { createdAt: "asc" } });
  }, OPTS);

  await check("customer erasure: rows naming the customer are pseudonymised, structure and other customer untouched", async () => {
    const before = await rows(T);
    await withTenantContext(T, (tx) => eraseCustomerIdentityTx(tx, T, ids.cust), OPTS);
    const after = await rows(T);
    assert.equal(after.length, before.length + 1, "one erasure row added");
    const custRow = after.find((r) => r.action === "customer_updated" && r.targetId === ids.cust)!;
    assert.ok(!JSON.stringify(custRow.metadata).includes(`cust@${sub}`), "customer email scrubbed from metadata");
    assert.equal((custRow.metadata as { count: number }).count, 3, "non-PII metadata kept");
    const b = before.find((r) => r.id === custRow.id)!;
    for (const k of ["id", "actorUserId", "tenantId", "action", "targetType", "targetId", "createdAt"] as const) assert.equal(String(custRow[k]), String(b[k]), k);
    const otherRow = after.find((r) => r.targetId === ids.other)!;
    assert.ok(JSON.stringify(otherRow.metadata).includes(`other@${sub}`), "another customer's row untouched");
    const ownerRow = after.find((r) => r.action === "customer_updated" && r.targetId === ids.cust)!;
    assert.equal(ownerRow.actorNameSnapshot, "Owner Person", "staff actor (not erased) keeps their name");
  });

  await check("DB trigger still refuses a change to structural columns, even with the pseudonymize flag", async () => {
    const r = (await rows(T))[0];
    await assert.rejects(() => withTenantContext(T, async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_pseudonymize', 'on', true)`;
      await tx.$executeRaw`UPDATE "AuditLog" SET "action" = 'forged' WHERE id = ${r.id}`;
    }, OPTS), /append-only|insufficient|permission/i);
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "AuditLog" SET "actorNameSnapshot" = 'x' WHERE id = ${r.id}`, OPTS), /append-only|insufficient|permission/i);
  });

  // officers: one only listed by T (deleted), one shared with T2 (kept)
  await withTenantContext(T, async (tx) => {
    const o1 = await tx.$queryRaw<{ create_officer: string }[]>`SELECT create_officer(${"cfo1" + sub}, 'Officer Only', NULL, '+100', NULL, NULL, ARRAY[]::text[])`;
    const o2 = await tx.$queryRaw<{ create_officer: string }[]>`SELECT create_officer(${"cfo2" + sub}, 'Officer Shared', NULL, '+101', NULL, NULL, ARRAY[]::text[])`;
    officerA = o1[0].create_officer; officerShared = o2[0].create_officer;
    for (const o of [officerA, officerShared]) await tx.officerTenantListing.create({ data: { officerId: o, tenantId: T, role: "Agronomist", lat: 1, lng: 1, consentRecordedAt: new Date() } });
  }, OPTS);
  await withTenantContext(T2, (tx) => tx.officerTenantListing.create({ data: { officerId: officerShared, tenantId: T2, role: "Agronomist", lat: 1, lng: 1, consentRecordedAt: new Date() } }), OPTS);

  await prisma.tenant.update({ where: { id: T }, data: { deletedAt: new Date(Date.now() - 40 * 864e5), deletionRecoveryExpiresAt: new Date(Date.now() - 864e5) } });
  await check("tenant purge: audit PII scrubbed (platform actor name kept), officers/listings removed, shared officer kept", async () => {
    const res = await hardDeleteTenant(T);
    assert.equal(res.result, "purged");
    const after = await rows(T);
    assert.ok(after.length >= 4, "rows retained");
    for (const r of after) {
      const txt = JSON.stringify(r.metadata) + r.actorNameSnapshot;
      assert.ok(!txt.includes(`@${sub}.example.test`), "email left in " + r.action);
      assert.ok(!/Owner Person|Real Customer/.test(r.actorNameSnapshot), "tenant user name left in " + r.action);
    }
    const plat = after.filter((r) => r.actorUserId === "plat_staff_1");
    assert.ok(plat.length >= 2 && plat.every((r) => r.actorNameSnapshot === "Platform Staffer"), "platform staff identity kept");
    assert.ok(!JSON.stringify(after.find((r) => r.action === "tenant_deleted")!.metadata).includes("CF audit"), "store name scrubbed on platform row");
    const left = await withTenantContext(T, (tx) => tx.officerTenantListing.count({ where: { tenantId: T } }), OPTS);
    assert.equal(left, 0);
    const off = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Officer" WHERE id IN (${officerA}, ${officerShared})`;
    assert.deepEqual(off.map((o) => o.id), [officerShared]);
  });
  await check("purge_tenant_officers refuses a foreign tenant context and a live tenant", async () => {
    await assert.rejects(() => withTenantContext(T2, (tx) => tx.$executeRaw`SELECT purge_tenant_officers(${T})`, OPTS), /mismatch|insufficient/i);
    await assert.rejects(() => withTenantContext(T2, (tx) => tx.$executeRaw`SELECT purge_tenant_officers(${T2})`, OPTS), /not soft-deleted|insufficient/i);
  });
  void pseudonymizeAuditLog;
} finally {
  for (const t of tenants) {
    // app_user cannot delete Officer rows: the sanctioned SECURITY DEFINER purge (needs a soft-deleted tenant) removes them.
    await prisma.tenant.update({ where: { id: t }, data: { deletedAt: new Date() } }).catch(() => 0);
    await withTenantContext(t, (tx) => tx.$executeRaw`SELECT purge_tenant_officers(${t})`, OPTS).catch((e) => console.log("officer cleanup", String(e).slice(0, 100)));
    await purgeTenant(t).catch((e) => console.log("purge", String(e).slice(0, 100)));
  }
  const left = await prisma.tenant.count({ where: { id: { in: tenants } } });
  console.log("tenants left:", left, "failures:", failures);
  await prisma.$disconnect();
  process.exit(failures || left ? 1 : 0);
}
