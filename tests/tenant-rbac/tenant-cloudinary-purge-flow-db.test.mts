// Flow (real Neon, throwaway tenants tag cdl3): hardDeleteTenant calls the whole-tenant Cloudinary purge AFTER commit, records
// ok/failed audit rows, a failure never aborts the purge, and the nightly retry list picks up failed tenants until a success row.
// Run: npx tsx --env-file=.env.local tests/tenant-rbac/tenant-cloudinary-purge-flow-db.test.mts
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { prisma } = await import("../../lib/prisma");
const { hardDeleteTenant, purgeDeps, purgeAndRecordTenantAssets, tenantsNeedingAssetPurge } = await import("../../lib/inngest/functions/tenant-deletion-expiry");
const run = Date.now().toString(36);
let pass = 0;
const ok = (n: string) => { pass++; console.log("ok  " + n); };
const origAssets = purgeDeps.purgeAssets;
const origDestroy = purgeDeps.destroyAsset;
const ids: string[] = [];
async function expiredTenant(tag: string) {
  const id = await createTenant(`cdl3-${tag}-${run}`, "startup", `cdl3 ${tag}`);
  ids.push(id);
  await prisma.tenant.update({ where: { id }, data: { deletedAt: new Date(Date.now() - 40 * 86_400_000), deletionRecoveryExpiresAt: new Date(Date.now() - 86_400_000) } });
  return id;
}
const fakeRes = (tenantId: string, okFlag: boolean) => ({ tenantId, ok: okFlag, deleted: 3, calls: 18, retries: 0, foldersDeleted: 1, errors: okFlag ? [] : ["boom"] });
const { withTenantContext } = await import("../../lib/auth-db");
const rows = (tenantId: string) => withTenantContext(tenantId, async (tx) => {
  return tx.auditLog.findMany({ where: { tenantId, action: { in: ["tenant_assets_purged", "tenant_assets_purge_failed"] } }, orderBy: { createdAt: "asc" }, select: { action: true } });
});
try {
  purgeDeps.destroyAsset = async () => true;

  // 1. success: called once, AFTER commit (hardDeletedAt already set), success row recorded
  const a = await expiredTenant("a");
  let seenHardDeleted: Date | null | undefined;
  const calledWith: string[] = [];
  purgeDeps.purgeAssets = async (id) => {
    calledWith.push(id);
    seenHardDeleted = (await prisma.tenant.findUnique({ where: { id }, select: { hardDeletedAt: true } }))?.hardDeletedAt;
    return fakeRes(id, true);
  };
  const r = await hardDeleteTenant(a);
  assert.equal(r.result, "purged");
  assert.deepEqual(calledWith, [a]);
  assert.ok(seenHardDeleted, "asset purge ran only after the DB transaction committed");
  assert.deepEqual((await rows(a)).map((x) => x.action), ["tenant_assets_purged"]);
  ok("purge runs once, after commit, success recorded");

  // 2. failure + throw: hard delete still reports purged, failed row, nightly retry list includes it
  const b = await expiredTenant("b");
  purgeDeps.purgeAssets = async () => { throw new Error("cloudinary down"); };
  const rb = await hardDeleteTenant(b);
  assert.equal(rb.result, "purged");
  assert.equal((await prisma.tenant.findUnique({ where: { id: b }, select: { hardDeletedAt: true } }))?.hardDeletedAt !== null, true);
  assert.deepEqual((await rows(b)).map((x) => x.action), ["tenant_assets_purge_failed"]);
  assert.ok((await tenantsNeedingAssetPurge()).includes(b));
  assert.ok(!(await tenantsNeedingAssetPurge()).includes(a));
  ok("a failing/throwing asset purge never fails the hard delete; failure is recorded and queued for retry");

  // 3. retry succeeds -> no longer queued
  purgeDeps.purgeAssets = async (id) => fakeRes(id, true);
  await purgeAndRecordTenantAssets(b);
  assert.ok(!(await tenantsNeedingAssetPurge()).includes(b));
  assert.deepEqual((await rows(b)).map((x) => x.action), ["tenant_assets_purge_failed", "tenant_assets_purged"]);
  ok("nightly retry clears the queue entry once a success row exists");

  // 4. not purgeable (restored/not expired) -> no Cloudinary call
  const c = await createTenant(`cdl3-c-${run}`, "startup", "cdl3 c"); ids.push(c);
  let called = 0;
  purgeDeps.purgeAssets = async (id) => { called++; return fakeRes(id, true); };
  assert.equal((await hardDeleteTenant(c)).result, "skipped");
  assert.equal(called, 0);
  ok("skipped (live) tenant never reaches Cloudinary");
  console.log(`tenant-cloudinary-purge flow: ${pass} passed`);
} finally {
  purgeDeps.purgeAssets = origAssets;
  purgeDeps.destroyAsset = origDestroy;
  for (const id of ids) {
    await withTenantContext(id, async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.$executeRaw`DELETE FROM "AuditLog" WHERE "tenantId" = ${id}`;
    }).catch(() => undefined);
    await purgeTenant(id).catch(() => undefined);
  }
  await prisma.$disconnect();
}
