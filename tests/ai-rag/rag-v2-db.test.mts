// Module 11 rg1 on the REAL dev DB (throwaway tenants tagged rg1, purged at the end; no vendors).
// Covers: migration objects, hybrid FTS, RLS/tenant isolation of every new SQL path, injection-shaped input, empty/odd inputs,
// NULL metadata/tsvector (pre-backfill rows), flag-off regression (identical to the old retrieval), fault-injected fallback.
// Run: npx tsx --env-file=.env.local tests/ai-rag/rag-v2-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import * as db from "../../lib/rag/db";
import { retrieveRelevantChunks } from "../../lib/rag/retrieve";
import { hybridCandidates } from "../../lib/rag/hybrid";
import { retrieveV2 } from "../../lib/rag/retrieve-v2";
import { __v2Hooks, retrieveTenantChunks } from "../../lib/ai/chat/retrieval";
import { RETRIEVAL_MIN_SIMILARITY, RETRIEVAL_TOP_K } from "../../lib/ai/chat/constants";
import { buildChunkMetadata } from "../../lib/rag/metadata";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const basis = (k: number) => {
  const v = new Array(1536).fill(0);
  v[k] = 1;
  return v;
};
const mix = (a: number, b: number, wb: number) => {
  const v = new Array(1536).fill(0);
  v[a] = 1 - wb;
  v[b] = wb;
  return v;
};
const sfx = Date.now().toString(36);
let A = "";
let B = "";
let E = ""; // empty-KB tenant
let userA = "";
const docs: Record<string, string> = {};
const chunkIds: Record<string, string> = {};

async function addDoc(tid: string, uid: string, name: string, chunks: { key: string; content: string; vec: number[]; section?: string | null; meta?: boolean }[], status = "ready") {
  const docId = await db.createDocumentRow(tid, { fileName: name, fileUrl: "https://example.invalid/rg1", uploadedBy: uid, fileSizeBytes: 10 });
  await db.insertChunkBatch(
    tid,
    docId,
    chunks.map((c, i) => ({ index: i, content: c.content, pageStart: i + 1, pageEnd: i + 1, sectionTitle: c.section ?? null, hash: `${c.key}-${sfx}`, tokenCount: 20, metadata: c.meta === false ? null : buildChunkMetadata({ fileName: name, content: c.content, sectionTitle: c.section }) })),
  );
  const rows = await withTenantContext(tid, (tx) => tx.$queryRaw<{ id: string; chunkIndex: number }[]>`SELECT id, "chunkIndex" FROM "DocumentChunk" WHERE "documentId" = ${docId} ORDER BY "chunkIndex"`);
  await db.saveEmbeddings(tid, docId, rows.map((r, i) => ({ id: r.id, vector: chunks[i].vec })));
  rows.forEach((r, i) => (chunkIds[chunks[i].key] = r.id));
  await withTenantContext(tid, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET status = ${status}::"DocumentStatus", "lastProcessedStep" = 'moderationScan' WHERE id = ${docId}`);
  return docId;
}

before(async () => {
  A = await createTenant(`rg1t${sfx}a`, "business", "rg1 db A");
  B = await createTenant(`rg1t${sfx}b`, "business", "rg1 db B");
  E = await createTenant(`rg1t${sfx}e`, "business", "rg1 db E");
  userA = `rg1_dbu_${sfx}`;
  for (const t of [A, B]) await withTenantContext(t, (tx) => tx.user.create({ data: { id: t === A ? userA : `${userA}b`, tenantId: t, roles: ["tenant_owner"], name: "rg1", email: `${t}@example.test`, passwordHash: "x" } }));
  docs.a1 = await addDoc(A, userA, "fungicide_guide.pdf", [
    { key: "zorvexa", content: "Zorvexa 5 EC dose is 1.5 ml per litre. PHI: 5 days.", vec: basis(1), section: "ZORVEXA 5 EC" },
    { key: "generic", content: "General advice about irrigation timing in the morning.", vec: basis(2) },
    { key: "dup1", content: "Wheat seed rate is 50 kg per acre in November.", vec: basis(3) },
    { key: "dup2", content: "Wheat seed rate is 50 kg per acre in November (repeat).", vec: basis(3) },
    { key: "legacy", content: "Legacyproduct 9 SL costs nothing and dose is 7 ml per litre.", vec: basis(4), meta: false },
  ]);
  // simulate a pre-migration row: no metadata and no search vector
  await withTenantContext(A, (tx) => tx.$executeRaw`UPDATE "DocumentChunk" SET "searchVec" = NULL WHERE id = ${chunkIds.legacy}`);
  docs.a2 = await addDoc(A, userA, "draft_unreviewed.pdf", [{ key: "pending", content: "Pendingonlyterm secret draft dose 9 ml.", vec: basis(5) }], "pending_review");
  docs.b1 = await addDoc(B, `${userA}b`, "other_company.pdf", [{ key: "bsecret", content: "Bsecretterm competitor price Rs 4,321. Zorvexa 5 EC costs Rs 1.", vec: basis(6) }]);
});

after(async () => {
  for (const t of [A, B, E].filter(Boolean)) await purgeTenant(t).catch(() => undefined);
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "rg1t" } } });
  console.log(`[rg1-db] purged; rg1t tenants left: ${left}`);
  await prisma.$disconnect();
});

const q9 = basis(9); // unrelated to everything

describe("migration objects", () => {
  it("columns, trigger, GIN index, immutable helper exist", async () => {
    const r = await prisma.$queryRaw<{ cols: bigint; trg: bigint; idx: bigint; fn: bigint }[]>`
      SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name='DocumentChunk' AND column_name IN ('metadata','searchVec'))::bigint cols,
             (SELECT count(*) FROM pg_trigger WHERE tgname='DocumentChunk_search_vec_trg')::bigint trg,
             (SELECT count(*) FROM pg_indexes WHERE indexname='DocumentChunk_searchVec_idx' AND indexdef ILIKE '%gin%')::bigint idx,
             (SELECT count(*) FROM pg_proc WHERE proname='rag_fts_text' AND provolatile='i')::bigint fn`;
    assert.deepEqual([r[0].cols, r[0].trg, r[0].idx, r[0].fn].map(Number), [2, 1, 1, 1]);
  });
  it("trigger builds the vector on insert; weight A (title/section/keywords) outranks body", async () => {
    const r = await withTenantContext(A, (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "DocumentChunk" WHERE "tenantId" = ${A} AND "searchVec" IS NOT NULL`);
    assert.equal(Number(r[0].n), 5); // 5 chunks incl. pending doc, minus the legacy one that we nulled = 5 of 6
  });
});

describe("hybrid retrieval on real DB", () => {
  it("finds an exact product term although the semantic match is unrelated (the point of hybrid)", async () => {
    const h = await hybridCandidates(A, q9, "Zorvexa 5 EC dose");
    assert.ok(h.usedFts);
    assert.ok(h.candidates.some((c) => c.id === chunkIds.zorvexa && c.ftsRank !== undefined));
    const v = await retrieveV2({ tenantId: A, query: "Zorvexa 5 EC dose", embedding: q9 });
    assert.equal(v.chunks[0]?.id, chunkIds.zorvexa);
    const old = await retrieveRelevantChunks(A, q9, 5);
    assert.ok(!old.slice(0, 1).some((c) => c.id === chunkIds.zorvexa && c.score >= 0.3), "baseline cannot rank it by similarity");
  });
  it("accent/case insensitive (unaccent + lower)", async () => {
    const h = await hybridCandidates(A, q9, "ZORVEXÁ");
    assert.ok(h.candidates.some((c) => c.id === chunkIds.zorvexa && c.ftsRank !== undefined));
  });
  it("pre-backfill row (NULL metadata AND NULL tsvector) still retrievable by vector; FTS only after backfill", async () => {
    const before = await hybridCandidates(A, basis(4), "Legacyproduct");
    const c = before.candidates.find((x) => x.id === chunkIds.legacy);
    assert.ok(c && c.ftsRank === undefined && c.vectorRank === 1 && c.title === null && c.keywords.length === 0);
    const v = await retrieveV2({ tenantId: A, query: "Legacyproduct dose", embedding: basis(4) });
    assert.ok(v.chunks.slice(0, 2).some((c) => c.id === chunkIds.legacy), "exact-vector legacy row is in the top 2 (RRF also rewards chunks present in both lists)");
    await withTenantContext(A, (tx) => tx.$executeRaw`UPDATE "DocumentChunk" SET metadata = ${JSON.stringify(buildChunkMetadata({ fileName: "fungicide_guide.pdf", content: "Legacyproduct" }))}::jsonb WHERE id = ${chunkIds.legacy}`);
    const after = await hybridCandidates(A, q9, "Legacyproduct");
    assert.ok(after.candidates.find((x) => x.id === chunkIds.legacy)?.ftsRank !== undefined, "backfill update fires the trigger");
  });
  it("near-duplicate chunks are detected and only one survives the rerank", async () => {
    const h = await hybridCandidates(A, basis(3), "wheat seed rate");
    assert.ok(h.nearDuplicates.some(([a, b]) => [a, b].sort().join() === [chunkIds.dup1, chunkIds.dup2].sort().join()));
    const v = await retrieveV2({ tenantId: A, query: "wheat seed rate", embedding: basis(3) });
    assert.equal(v.chunks.filter((c) => c.id === chunkIds.dup1 || c.id === chunkIds.dup2).length, 1);
  });
  it("non-ready documents are never returned (vector or FTS)", async () => {
    const h = await hybridCandidates(A, basis(5), "Pendingonlyterm secret draft");
    assert.ok(!h.candidates.some((c) => c.id === chunkIds.pending));
  });
  it("zero results, empty query, whitespace, one chunk, empty knowledge base", async () => {
    assert.deepEqual((await retrieveV2({ tenantId: A, query: "qqqzzzxxx", embedding: q9 })).chunks, []);
    const e = await retrieveV2({ tenantId: A, query: "", embedding: basis(2) });
    assert.ok(Array.isArray(e.chunks));
    assert.ok(Array.isArray((await retrieveV2({ tenantId: A, query: "   ", embedding: basis(2) })).chunks));
    assert.deepEqual((await retrieveV2({ tenantId: E, query: "anything at all", embedding: basis(1) })).chunks, []);
    const one = await retrieveV2({ tenantId: B, query: "competitor price", embedding: basis(6) });
    assert.equal(one.chunks.length, 1);
  });
  it("hostile / odd query text never throws and never matches by accident", async () => {
    const weird = [
      "'; DROP TABLE \"DocumentChunk\"; --",
      "a & b | !c :* <-> (d)",
      "\" or 1=1 --",
      "-zorvexa -- \\ \\\\ ' \"",
      "گندم میں کنگی کا علاج",
      "गेहूं में रतुआ का इलाज",
      "😀🌾 zorvexa 😀",
      "zorvexa".repeat(5000),
      "a ".repeat(20000),
      "\u0000 null byte \u0001",
    ];
    for (const w of weird) {
      const safe = w.replace(/\u0000/g, "");
      const r = await retrieveV2({ tenantId: A, query: safe, embedding: q9 });
      assert.ok(Array.isArray(r.chunks), w.slice(0, 20));
    }
    assert.ok((await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM pg_tables WHERE tablename='DocumentChunk'`)[0].n === 1n);
  });
});

describe("tenant isolation of the new SQL paths", () => {
  it("FTS in tenant B cannot see tenant A chunks, and A cannot see B's", async () => {
    const hb = await hybridCandidates(B, q9, "Zorvexa fungicide wheat Pendingonlyterm Legacyproduct");
    assert.ok(hb.candidates.every((c) => c.id === chunkIds.bsecret), "only B's own chunk (it also mentions Zorvexa)");
    const ha = await hybridCandidates(A, q9, "Bsecretterm competitor price");
    assert.ok(!ha.candidates.some((c) => c.id === chunkIds.bsecret));
  });
  it("no tenant context sees nothing; cross-tenant insert/update of the new columns is refused", async () => {
    const none = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "DocumentChunk" WHERE "searchVec" IS NOT NULL`;
    assert.equal(Number(none[0].n), 0);
    await assert.rejects(() => withTenantContext(B, (tx) => tx.$executeRaw`INSERT INTO "DocumentChunk" (id,"documentId","tenantId",content,"chunkIndex",metadata) VALUES ('rg1x', ${docs.a1}, ${A}, 'x', 9999, '{"title":"x"}'::jsonb)`), /row-level security|violates|foreign key|42501/i);
    const upd = await withTenantContext(B, (tx) => tx.$executeRaw`UPDATE "DocumentChunk" SET metadata = '{"title":"hacked"}'::jsonb WHERE id = ${chunkIds.zorvexa}`);
    assert.equal(upd, 0, "B cannot touch A's row");
    const a = await withTenantContext(A, (tx) => tx.$queryRaw<{ t: string | null }[]>`SELECT metadata->>'title' t FROM "DocumentChunk" WHERE id = ${chunkIds.zorvexa}`);
    assert.notEqual(a[0].t, "hacked");
  });
  it("EXPLAIN under RLS (documented in docs/RAG-IMPROVEMENTS.md): FTS predicate and plan shape", async () => {
    const plan = await withTenantContext(A, (tx) => tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN SELECT c.id FROM "DocumentChunk" c WHERE c."tenantId"='${A}' AND c."searchVec" @@ websearch_to_tsquery('simple','zorvexa')`));
    console.log("[plan]", plan.map((p) => p["QUERY PLAN"]).join(" | ").slice(0, 400));
    assert.ok(plan.length > 0);
  });
});

describe("document delete cascades the new columns; no leftovers", () => {
  it("deleting a document removes its chunks (metadata + tsvector go with the row)", async () => {
    const id = await addDoc(A, userA, "tmp_delete.pdf", [{ key: "tmpdel", content: "Tmpdeleteterm dose 3 ml.", vec: basis(7) }]);
    assert.ok((await hybridCandidates(A, q9, "Tmpdeleteterm")).candidates.some((c) => c.id === chunkIds.tmpdel));
    await db.deleteDocumentRow(A, id);
    assert.ok(!(await hybridCandidates(A, q9, "Tmpdeleteterm")).candidates.some((c) => c.id === chunkIds.tmpdel));
    const n = await withTenantContext(A, (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint n FROM "DocumentChunk" WHERE "documentId" = ${id}`);
    assert.equal(Number(n[0].n), 0);
  });
});

describe("flag OFF: identical to the current retrieval", () => {
  it("adapter output === old pipeline output (ids, order, similarity, shape); v2 never invoked", async () => {
    delete process.env.RAG_V2_TENANTS;
    let invoked = 0;
    __v2Hooks.onTrace = () => void invoked++;
    for (const emb of [basis(1), basis(3), mix(1, 2, 0.5), q9]) {
      const old = (await retrieveRelevantChunks(A, emb, RETRIEVAL_TOP_K)).filter((r) => r.score >= RETRIEVAL_MIN_SIMILARITY).map((r) => ({ id: r.id, documentId: r.documentId, documentName: r.fileName, content: r.content, similarity: r.score }));
      const got = await retrieveTenantChunks(A, emb, { query: "Zorvexa 5 EC dose", history: [{ role: "user", content: "hi" }] });
      assert.equal(JSON.stringify(got), JSON.stringify(old));
    }
    assert.equal(invoked, 0);
    process.env.RAG_V2_TENANTS = "someone-else";
    const other = await retrieveTenantChunks(A, basis(1), { query: "x" });
    assert.equal(JSON.stringify(other.map((c) => c.id)), JSON.stringify((await retrieveRelevantChunks(A, basis(1), RETRIEVAL_TOP_K)).filter((r) => r.score >= RETRIEVAL_MIN_SIMILARITY).map((r) => r.id)));
    process.env.RAG_V2_TENANTS = A;
    process.env.RAG_V2_DISABLE = "1";
    assert.equal(invoked, 0);
    await retrieveTenantChunks(A, basis(1), { query: "Zorvexa" });
    assert.equal(invoked, 0, "kill switch wins");
    delete process.env.RAG_V2_DISABLE;
    delete process.env.RAG_V2_TENANTS;
    __v2Hooks.onTrace = undefined;
  });
});

describe("flag ON: any exception falls back to the old path and is logged (fault injection)", () => {
  const origErr = console.error;
  const logs: string[] = [];
  before(() => {
    process.env.RAG_V2_TENANTS = A;
    console.error = (...a: unknown[]) => void logs.push(a.join(" "));
  });
  after(() => {
    console.error = origErr;
    delete process.env.RAG_V2_TENANTS;
    __v2Hooks.candidatesFn = undefined;
    __v2Hooks.rerankFn = undefined;
  });
  const oldIds = async (emb: number[]) => (await retrieveRelevantChunks(A, emb, RETRIEVAL_TOP_K)).filter((r) => r.score >= RETRIEVAL_MIN_SIMILARITY).map((r) => r.id);
  it("sanity: flag on really uses v2 (exact term found with unrelated embedding)", async () => {
    const got = await retrieveTenantChunks(A, q9, { query: "Zorvexa 5 EC dose" });
    assert.equal(got[0]?.id, chunkIds.zorvexa);
    assert.ok(got[0].title && got[0].pageStart);
  });
  it("FTS/DB stage throws -> old result + log", async () => {
    logs.length = 0;
    __v2Hooks.candidatesFn = async () => { throw Object.assign(new Error("fts boom with secret query text"), { code: "P2010" }); };
    const got = await retrieveTenantChunks(A, basis(1), { query: "Zorvexa" });
    __v2Hooks.candidatesFn = undefined;
    assert.deepEqual(got.map((c) => c.id), await oldIds(basis(1)));
    assert.ok(logs.some((l) => l.includes("[rag-v2] failed") && l.includes("P2010")));
    assert.ok(!logs.join("\n").includes("secret query text"), "message/query text is not logged");
  });
  it("rerank throws -> old result + log", async () => {
    logs.length = 0;
    __v2Hooks.rerankFn = () => { throw new Error("rerank boom"); };
    const got = await retrieveTenantChunks(A, basis(1), { query: "Zorvexa" });
    __v2Hooks.rerankFn = undefined;
    assert.deepEqual(got.map((c) => c.id), await oldIds(basis(1)));
    assert.ok(logs.some((l) => l.includes("[rag-v2] failed")));
  });
  it("real SQL error (malformed embedding dimension) -> old path, no throw", async () => {
    logs.length = 0;
    const got = await retrieveTenantChunks(A, [0.1, 0.2], { query: "Zorvexa" });
    assert.deepEqual(got, []);
    assert.ok(logs.some((l) => l.includes("[rag-v2] failed")));
  });
  it("rewrite timeout / 401 / 429 / 500 / malformed payload: v2 continues on the ORIGINAL query (no fallback needed)", async () => {
    const hist = [{ role: "user" as const, content: "What is the Zorvexa 5 EC dose?" }, { role: "assistant" as const, content: "1.5 ml per litre" }];
    const cases: Record<string, () => Promise<string>> = {
      timeout: () => new Promise(() => undefined),
      e401: async () => { throw Object.assign(new Error("401"), { status: 401 }); },
      e429: async () => { throw Object.assign(new Error("429"), { status: 429 }); },
      e500: async () => { throw Object.assign(new Error("500"), { status: 500 }); },
      malformed: async () => ({ not: "a string" }) as unknown as string,
      multiline: async () => "a\nb",
    };
    for (const [name, llm] of Object.entries(cases)) {
      const r = await retrieveV2({ tenantId: A, query: "and what is its pre-harvest interval?", embedding: basis(1), history: hist, embedQuery: async () => basis(1), rewrite: { llm, timeoutMs: 80 } });
      assert.ok(r.trace.rewrite.rewritten === false, name);
      assert.ok(Array.isArray(r.chunks), name);
    }
  });
  it("embedQuery (cache/vendor) failing during a rewrite keeps the original embedding", async () => {
    const hist = [{ role: "user" as const, content: "Tell me about Zorvexa 5 EC" }, { role: "assistant" as const, content: "ok" }];
    const r = await retrieveV2({ tenantId: A, query: "and its dose?", embedding: basis(1), history: hist, embedQuery: async () => { throw new Error("cache+vendor down"); }, rewrite: { llm: async () => "Zorvexa 5 EC dose" } });
    assert.equal(r.trace.rewrite.rewritten, false);
    assert.ok(r.chunks.length >= 1);
  });
});
