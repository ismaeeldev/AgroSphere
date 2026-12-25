// DEV-ONLY: in-process stand-in for the Inngest worker (no Inngest dev server here) for a job on the THROWAWAY tenant cmrc2.
//   npx tsx --env-file=.env.local scripts/storefront/commerce2-worker.mts <jobId> '<mapping json>'
const { prisma } = await import("../../lib/prisma");
const db = await import("../../lib/product-import/db");
const { processNextBatch, realDeps } = await import("../../lib/product-import/engine");
const t = await prisma.tenant.findUnique({ where: { subdomain: "cmrc2" }, select: { id: true } });
if (!t) throw new Error("cmrc2 missing");
const [jobId, mapping] = [process.argv[2], JSON.parse(process.argv[3])];
try {
  const { withTenantContext } = await import("../../lib/auth-db");
  const owner = await withTenantContext(t.id, (tx) => tx.user.findFirst({ where: { tenantId: t.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }));
  if (!owner) throw new Error("owner missing");
  await db.queueJob(t.id, jobId, mapping, { id: owner.id, name: owner.name ?? "Owner" });
  const deps = realDeps();
  for (let i = 0; i < 50; i++) { const r = await processNextBatch(t.id, jobId, deps); console.log("batch", i, JSON.stringify(r)); if (r.done) break; }
  await db.completeJob(t.id, jobId);
  console.log("completed");
} finally { await prisma.$disconnect(); }
