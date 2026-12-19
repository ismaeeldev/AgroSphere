// C-017: RAG document upload storage quota is check-then-act (like C-012). 8 parallel uploads, room for exactly one.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-rag-quota-race-db.test.mts
import assert from "node:assert/strict";
import { createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { handleDocumentUpload, realUploadDeps } = await import("../../lib/rag/upload");
const { resolveStorageCapBytes } = await import("../../lib/storage-quota");
const T = await createTenant(`auditc17-${run}`, "business", `auditc17 ${run}`);
try {
  const cap = (await resolveStorageCapBytes(T))!;
  const { withTenantContext } = await import("../../lib/auth-db");
  const user = await withTenantContext(T, (tx) => tx.user.create({ data: { email: `c17-${run}@example.test`, name: "c17", passwordHash: "x", tenantId: T, roles: ["tenant_owner"] } }));
  const uploadedBy = user.id;
  await prisma.tenant.update({ where: { id: T }, data: { storageUsedBytes: BigInt(cap - 1000) } });
  const destroyed: string[] = [];
  const deps = {
    ...realUploadDeps,
    upload: async (b: Buffer) => ({ url: `https://res.cloudinary.com/x/raw/authenticated/agrosphere/${T}/ai-documents/${Math.random()}.pdf`, bytes: b.length } as never),
    enqueue: async () => undefined,
    destroy: async (u: string) => { destroyed.push(u); return true; },
  };
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(591, 0x20)]); // 600 bytes
  assert.equal(pdf.length, 600);
  // The slow remote dev DB can exceed the 15 s transaction limit when 8 uploads queue on the per-tenant advisory lock: that surfaces as a
  // retryable 502 (nothing committed, file destroyed), exactly what a browser retry does, so retry those (never a 201/409).
  const attempt = async (i: number) => {
    for (let k = 0; ; k++) {
      const r = await handleDocumentUpload({ tenantId: T, userId: uploadedBy, fileName: `race${i}.pdf`, mime: "application/pdf", bytes: pdf }, deps).catch(() => null);
      if (r && r.status !== 502) return r;
      if (k >= 4) throw new Error("upload kept failing with 502");
    }
  };
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => attempt(i)));
  const ok = rs.filter((r) => r.status === 201).length;
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { storageUsedBytes: true } });
  const docs = await withTenantContext(T, (tx) => tx.tenantDocument.count({ where: { tenantId: T } }));
  console.log(rs.map((r) => r.status).join(","), "used", Number(t.storageUsedBytes), "cap", cap);
  assert.equal(ok, 1, `exactly one fits (ok=${ok})`);
  assert.ok(rs.filter((r) => r.status !== 201).every((r) => r.status === 409 && (r.body as { error: string }).error === "storage_quota_exceeded"));
  assert.equal(Number(t.storageUsedBytes), cap - 400, "counter never exceeds the cap");
  assert.equal(docs, 1, "rejected uploads leave no row");
  assert.ok(destroyed.length >= 7, "orphan files destroyed");
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
