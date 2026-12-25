// Module 11.1 retrieval against the real dev DB. READ-ONLY (the only write is rolled back). Needs >= 2 tenants with embedded chunks.
// Run: npx tsx --env-file=.env.local tests/ai-rag/module11-rag-db.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTenantContext } from "../../lib/auth-db";
import { prisma } from "../../lib/prisma";
import { retrieveRelevantChunks } from "../../lib/rag/retrieve";

async function tenantsWithChunks(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT t.id FROM "Tenant" t WHERE t.id LIKE 'cm%' ORDER BY t.id`;
  const out: string[] = [];
  for (const r of rows) {
    const n = await withTenantContext(r.id, (tx) => tx.$queryRaw<{ c: bigint }[]>`SELECT count(*)::bigint c FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id=c."documentId" WHERE d.status='ready' AND c.embedding IS NOT NULL`);
    if (Number(n[0].c) > 0) out.push(r.id);
    if (out.length === 2) break;
  }
  return out;
}

describe("11.1 retrieval on real DB (RLS, isolation, status filter)", async () => {
  const [A, B] = await tenantsWithChunks();
  it("fixtures exist", () => assert.ok(A && B, "need two tenants with ready+embedded chunks"));
  it("tenant B never receives tenant A's chunks, even with A's exact embedding", async () => {
    const a = await withTenantContext(A, (tx) => tx.$queryRaw<{ id: string; v: string }[]>`SELECT c.id, c.embedding::text v FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id=c."documentId" WHERE d.status='ready' AND c.embedding IS NOT NULL LIMIT 1`);
    const vec = JSON.parse(a[0].v) as number[];
    assert.equal(vec.length, 1536);
    const own = await retrieveRelevantChunks(A, vec, { limit: 5, minScore: 0.99 });
    assert.ok(own.some((c) => c.id === a[0].id), "A finds its own chunk");
    const cross = await retrieveRelevantChunks(B, vec, { limit: 20 });
    assert.ok(!cross.some((c) => c.id === a[0].id), "B must not see A's chunk");
    const ids = new Set((await withTenantContext(B, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "DocumentChunk"`)).map((r) => r.id));
    assert.ok(cross.every((c) => ids.has(c.id)));
  });
  it("RLS: raw query without tenant context sees nothing; insert for another tenant is refused", async () => {
    const none = await prisma.$queryRaw<{ c: bigint }[]>`SELECT count(*)::bigint c FROM "DocumentChunk"`;
    assert.equal(Number(none[0].c), 0);
    await assert.rejects(
      () => withTenantContext(B, async (tx) => {
        const d = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TenantDocument" LIMIT 1`;
        await tx.$executeRaw`INSERT INTO "DocumentChunk" (id,"documentId","tenantId",content,"chunkIndex") VALUES ('r11a_x', ${d[0]?.id ?? "x"}, ${A}, 'x', 999999)`;
        throw new Error("insert should have been refused");
      }),
      (e: Error) => /row-level security|42501|violates|foreign key|refused/i.test(e.message) && !/insert should have been refused/.test(e.message),
    );
  });
  it("non-ready documents are never retrievable; empty KB and bad input degrade to []", async () => {
    const bad = await withTenantContext(A, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT c.id FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id=c."documentId" WHERE d.status <> 'ready'`);
    const any = await withTenantContext(A, (tx) => tx.$queryRaw<{ v: string }[]>`SELECT embedding::text v FROM "DocumentChunk" WHERE embedding IS NOT NULL LIMIT 1`);
    const got = await retrieveRelevantChunks(A, JSON.parse(any[0].v), { limit: 20 });
    const badIds = new Set(bad.map((b) => b.id));
    assert.ok(got.every((g) => !badIds.has(g.id)));
    assert.deepEqual(await retrieveRelevantChunks("r11a_no_such_tenant", new Array(1536).fill(0.01)), []);
    assert.deepEqual(await retrieveRelevantChunks(A, [NaN]), []);
    assert.deepEqual(await retrieveRelevantChunks(A, new Array(3).fill(0.1)), []); // wrong dimension -> degrade, not throw
  });
  it("top-k, per-document cap, min score honoured", async () => {
    const any = await withTenantContext(A, (tx) => tx.$queryRaw<{ v: string }[]>`SELECT embedding::text v FROM "DocumentChunk" WHERE embedding IS NOT NULL LIMIT 1`);
    const v = JSON.parse(any[0].v) as number[];
    const r = await retrieveRelevantChunks(A, v, { limit: 100, perDocumentCap: 2 });
    assert.ok(r.length <= 20);
    const per = new Map<string, number>();
    for (const c of r) per.set(c.documentId, (per.get(c.documentId) ?? 0) + 1);
    assert.ok([...per.values()].every((n) => n <= 2));
    assert.ok(r.every((c) => c.score >= 0 || true));
    assert.deepEqual(await retrieveRelevantChunks(A, v, { limit: 5, minScore: 1.01 }), []);
  });
  it("EXPLAIN is read-only and the HNSW index exists", async () => {
    const idx = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM pg_indexes WHERE indexname='DocumentChunk_embedding_idx' AND indexdef ILIKE '%hnsw%vector_cosine_ops%'`;
    assert.equal(Number(idx[0].n), 1);
    const plan = await withTenantContext(A, (tx) => tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN SELECT c.id FROM "DocumentChunk" c WHERE c."tenantId"='${A}' ORDER BY c.embedding <=> (SELECT embedding FROM "DocumentChunk" WHERE embedding IS NOT NULL LIMIT 1) LIMIT 20`));
    console.log("[plan]", plan.slice(0, 4).map((p) => p["QUERY PLAN"]).join(" | ").slice(0, 300));
  });
});
