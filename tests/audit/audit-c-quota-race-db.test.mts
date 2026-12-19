// Audit C-012: N parallel uploads at the storage cap must not overshoot it. Run: npx tsx --env-file=.env.local tests/audit/audit-c-quota-race-db.test.mts
import assert from "node:assert/strict";
import { createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { recordUploadedAsset } = await import("../../lib/storage-assets");
const { resolveStorageCapBytes } = await import("../../lib/storage-quota");
const T = await createTenant(`auditc3-${run}`, "business", `auditc3 ${run}`);
try {
  const cap = (await resolveStorageCapBytes(T))!;
  assert.ok(cap > 0);
  await prisma.tenant.update({ where: { id: T }, data: { storageUsedBytes: BigInt(cap - 1000) } });
  const rs = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => recordUploadedAsset(T, `https://res.cloudinary.com/x/image/upload/agrosphere/${T}/products/race${i}.png`, 600)));
  const ok = rs.filter((r) => r.status === "fulfilled").length;
  const rej = rs.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { storageUsedBytes: true } });
  const { withTenantContext } = await import("../../lib/auth-db");
  const rows = await withTenantContext(T, (tx) => tx.uploadedAsset.count({ where: { tenantId: T } }));
  assert.equal(ok, 1, `exactly one 600-byte upload fits in 1000 free bytes (ok=${ok})`);
  assert.ok(rej.every((r) => (r.reason as { code?: string }).code === "storage_quota_exceeded"));
  assert.equal(Number(t.storageUsedBytes), cap - 400, "counter never exceeds the cap");
  assert.equal(rows, 1, "rejected uploads leave no UploadedAsset row");
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
