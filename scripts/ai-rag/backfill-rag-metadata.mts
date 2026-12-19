// Module 11 rg1 - backfill chunk metadata (document title, crop/product keywords) and the full-text vector for chunks created
// before migration 20261116150000_rag_hybrid_search_11_1. NEVER re-embeds and never touches content or vectors.
// Setting "metadata" fires the BEFORE UPDATE trigger that recomputes "searchVec", so one UPDATE does both.
// Batched (default 500 rows), one short RLS-scoped transaction per batch per tenant, safe to re-run (only rows with NULL metadata).
//   npx tsx --env-file=.env.local scripts/ai-rag/backfill-rag-metadata.mts --dry-run        count what would change
//   npx tsx --env-file=.env.local scripts/ai-rag/backfill-rag-metadata.mts [--tenant <id>] [--batch 500]
import { withTenantContext } from "../../lib/auth-db";
import { prisma } from "../../lib/prisma";
import { buildChunkMetadata } from "../../lib/rag/metadata";

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const arg = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const only = arg("--tenant");
const batch = Math.max(50, Math.min(Number(arg("--batch")) || 500, 2000));

async function backfillTenant(tenantId: string): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.$queryRaw<{ id: string; content: string; sectionTitle: string | null; fileName: string }[]>`
        SELECT c.id, c.content, c."sectionTitle", d."fileName"
        FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id = c."documentId" AND d."tenantId" = ${tenantId}
        WHERE c."tenantId" = ${tenantId} AND c.metadata IS NULL
        ORDER BY c.id LIMIT ${batch}`,
    );
    if (!rows.length) return total;
    if (dry) return total + rows.length; // dry run: report the first batch size only per tenant (count query below is exact)
    const metas = rows.map((r) => JSON.stringify(buildChunkMetadata({ fileName: r.fileName, content: r.content, sectionTitle: r.sectionTitle })));
    await withTenantContext(tenantId, (tx) =>
      tx.$executeRaw`
        UPDATE "DocumentChunk" c SET metadata = v.m::jsonb
        FROM unnest(${rows.map((r) => r.id)}::text[], ${metas}::text[]) AS v(id, m)
        WHERE c.id = v.id AND c."tenantId" = ${tenantId}`,
    );
    total += rows.length;
  }
}

const tenants = only ? [{ id: only }] : await prisma.tenant.findMany({ select: { id: true } });
let grand = 0;
let touched = 0;
for (const t of tenants) {
  let n: number;
  if (dry) {
    const c = await withTenantContext(t.id, (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "DocumentChunk" WHERE "tenantId" = ${t.id} AND metadata IS NULL`);
    n = Number(c[0]?.n ?? 0);
  } else n = await backfillTenant(t.id);
  if (n) {
    touched++;
    grand += n;
    console.log(`${dry ? "would update" : "updated"} ${n} chunk(s) for tenant ${t.id}`);
  }
}
console.log(`${dry ? "DRY-RUN " : ""}done: ${grand} chunk(s) across ${touched} tenant(s) (of ${tenants.length}); no embeddings were touched.`);
await prisma.$disconnect();
process.exit(0);
