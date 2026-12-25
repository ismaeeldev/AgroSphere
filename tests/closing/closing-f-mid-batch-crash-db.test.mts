/* eslint-disable @typescript-eslint/no-explicit-any -- fake deps and a $transaction wrapper */
// Closing pass F item 8: a crash in the MIDDLE of batch 2 of (a) the RAG embed-document pipeline and (b) the product CSV import must resume
// idempotently: no duplicate chunks / products / rows, correct final status and counters. Real dev DB, THROWAWAY tenant (tag auda), purged.
// The crash is injected like a dead database connection: once armed, every prisma.$transaction rejects, so the interrupted unit leaves its row
// "pending" exactly as a killed process would. Disarmed, the same job is run again (what Inngest / the sweeper do).
// Run: npx tsx --env-file=.env.local tests/closing/closing-f-mid-batch-crash-db.test.mts
import assert from "node:assert/strict";

const H = await import("../helpers/audit-a.mts");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const rag = await import("../../lib/rag/db");
const { runDocumentPipeline, clearFileCache } = await import("../../lib/rag/pipeline");
const imp = await import("../../lib/product-import/db");
const { processNextBatch } = await import("../../lib/product-import/engine");
const { emptyMapping } = await import("../../lib/product-import/mapping");

let failures = 0;
const check = async (n: string, f: () => Promise<void>) => { try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 12).join(" | ")); } };

// ---- crash switch
let dead = false;
const origTx = (prisma as any).$transaction.bind(prisma);
(prisma as any).$transaction = (...a: any[]) => (dead ? Promise.reject(new Error("injected crash: connection reset")) : origTx(...a));
const step = { run: <T,>(_id: string, fn: () => Promise<T>) => fn() };

const fx = await H.seedTenant("business", [10], [10]);
(fx as any).catName = (await withTenantContext(fx.T, (tx) => tx.category.findFirst({ where: { tenantId: fx.T }, select: { name: true } })))!.name;
try {
  // ===================== (a) RAG embed-document: crash during extract batch 2 =====================
  await check("embed-document: crash while persisting batch 2, resume -> no duplicate chunks, status ready", async () => {
    clearFileCache();
    const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64, 1)]);
    const sentences = (p: number) => Array.from({ length: 40 }, (_, i) => `cfa page ${p} item ${i}: apply product at ${100 + i} ml per hectare after rain.`).join(" ");
    const pages = 45;
    let extractCalls = 0;
    const extractor = {
      async extractBatch(_b: Buffer, _m: string, from: number) {
        extractCalls++;
        if (extractCalls === 2) dead = true; // batch 2: the DB dies before this batch can be persisted
        const to = Math.min(pages, from + 19);
        const ps = Array.from({ length: to - from + 1 }, (_, i) => ({ page: from + i, text: `SECTION ${from + i}\n\n${sentences(from + i)}` }));
        return { text: ps.map((p) => p.text).join("\n\n"), pages: ps, totalPages: pages, nextPage: to < pages ? to + 1 : null };
      },
    };
    const vec = (n: number) => Array.from({ length: n }, () => new Array(1536).fill(0.01));
    const embedded: string[] = [];
    const deps: any = {
      fetchFile: async () => PDF,
      extractor,
      embedder: { embed: async (xs: string[]) => { embedded.push(...xs); return vec(xs.length); } },
      classify: async () => ({ flagged: false, score: 0.01 }),
      reserveBudget: async () => ({ allowed: true }),
      releaseBudget: async () => undefined,
    };
    const id = await rag.createDocumentRow(fx.T, { fileName: "cfa-crash.pdf", fileUrl: "https://example.invalid/cfa", uploadedBy: fx.owner, fileSizeBytes: 10 });
    await assert.rejects(() => runDocumentPipeline(step as any, deps, { tenantId: fx.T, documentId: id }), /injected crash|connection/i);
    dead = false;
    const mid = await rag.countChunks(fx.T, id);
    assert.ok(mid.total > 0, "batch 1 chunks were persisted before the crash");
    // resume (cold: no in-memory step cache, like a fresh worker)
    clearFileCache();
    const r = await runDocumentPipeline(step as any, deps, { tenantId: fx.T, documentId: id });
    assert.ok(["ready", "pending_review"].includes(String(r.finalStatus)), String(r.finalStatus)); // moderation outcome is tenant-policy dependent; the point is: pipeline completes, not failed
    const end = await rag.countChunks(fx.T, id);
    assert.equal(end.unembedded, 0);
    assert.ok(end.total > mid.total, "batch 2 and 3 chunks were added on resume");
    const idx = await withTenantContext(fx.T, (tx) => tx.$queryRaw<{ chunkIndex: number; n: bigint }[]>`SELECT "chunkIndex", count(*) AS n FROM "DocumentChunk" WHERE "documentId" = ${id} GROUP BY "chunkIndex" HAVING count(*) > 1`, { timeout: 60_000 });
    assert.equal(idx.length, 0, "no duplicate chunk index");
    assert.equal(new Set(embedded).size, embedded.length, "no chunk was embedded (billed) twice");
    const doc = await rag.getDocument(fx.T, id);
    assert.ok(["ready", "pending_review"].includes(String(doc?.status)), String(doc?.status));
    assert.equal(doc?.pagesDone, pages);
    // a second full replay is a no-op
    const again = await runDocumentPipeline(step as any, deps, { tenantId: fx.T, documentId: id });
    assert.equal(again.skipped, "not_processing");
    assert.equal((await rag.countChunks(fx.T, id)).total, end.total);
  });

  // ===================== (b) product CSV import: crash during batch 2 =====================
  await check("product import: crash in batch 2, resume -> every row imported exactly once, counters from rows, job completed", async () => {
    dead = false;
    const rows = Array.from({ length: 7 }, (_, i) => [`CFA Product ${i + 1}`, String(10 + i), `cfa-${fx.sub}-${i + 1}`]);
    const job = await imp.createUploadedJob(fx.T, fx.owner, { fileName: "cfa.csv", fileSizeBytes: 100, fileHash: "h" + Date.now(), headers: ["name", "price", "sku"] }, rows);
    const mapping = { ...emptyMapping(), name: 0, price: 1, sku: 2, category: null } as any;
    // category is required: map every row to the seeded category by a constant column
    const withCat = rows.map((r) => [...r, (fx as any).catName, "5", Array.from({ length: 24 }, (_, k) => "word" + k).join(" "), "https://img.example.invalid/x.png"]);
    await withTenantContext(fx.T, (tx) => tx.productImportRow.deleteMany({ where: { jobId: job.id } }));
    await withTenantContext(fx.T, (tx) => tx.productImportRow.createMany({ data: withCat.map((cells, i) => ({ jobId: job.id, tenantId: fx.T, rowNumber: i + 1, cells, rowHash: "rh" + i + job.id })) }));
    mapping.category = 3; mapping.stock = 4; mapping.description = 5; mapping.imageUrls = 6; mapping.stock = 4;
    await imp.queueJob(fx.T, job.id, mapping, { id: fx.owner, name: "owner" });
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
    const fake: any = { fetchFile: async () => ({ bytes: png, type: "image/png", finalUrl: "https://img.example.invalid/x.png" }), storage: { hasRoom: async () => true, reserve: async () => true, release: async () => undefined, uploadImage: async (_t: string, _b: Buffer, id: string) => ({ url: `https://res.cloudinary.com/demo/image/upload/v1/agrosphere/${fx.T}/products/${id}.png`, bytes: png.length }), uploadLabel: async () => { throw new Error("no label"); }, destroy: async () => undefined } };

    const b1 = await processNextBatch(fx.T, job.id, fake, { batchSize: 3, rowConcurrency: 1 });
    assert.equal(b1.processed, 3);
    assert.equal(b1.done, false);
    dead = true; // crash inside batch 2
    await assert.rejects(() => processNextBatch(fx.T, job.id, fake, { batchSize: 3, rowConcurrency: 1 }), /injected crash|connection/i);
    dead = false;
    const mid = await withTenantContext(fx.T, (tx) => tx.productImportRow.groupBy({ by: ["status"], where: { jobId: job.id }, _count: true }));
    const midImported = mid.find((m) => m.status === "imported")?._count ?? 0;
    const why = await withTenantContext(fx.T, (tx) => tx.productImportRow.findMany({ where: { jobId: job.id, status: "failed" }, select: { failureCode: true, failureReason: true }, take: 3 }));
    assert.equal(midImported, 3, "only batch 1 committed; " + JSON.stringify(mid) + JSON.stringify(why));
    // resume until done (what the Inngest step loop / sweeper re-queue does)
    let guard = 0;
    for (;;) {
      const b = await processNextBatch(fx.T, job.id, fake, { batchSize: 3, rowConcurrency: 1 });
      if (b.done || ++guard > 6) break;
    }
    const fin = await withTenantContext(fx.T, (tx) => tx.productImportRow.groupBy({ by: ["status"], where: { jobId: job.id }, _count: true }));
    assert.deepEqual(Object.fromEntries(fin.map((f) => [f.status, f._count])), { imported: 7 });
    const products = await withTenantContext(fx.T, (tx) => tx.product.findMany({ where: { tenantId: fx.T, name: { startsWith: "CFA Product" } }, select: { name: true, sku: true } }));
    assert.equal(products.length, 7, "exactly one product per row");
    assert.equal(new Set(products.map((p) => p.sku)).size, 7);
    const j = await imp.getJob(fx.T, job.id);
    assert.equal(j?.importedCount, 7);
    assert.equal(j?.failedCount, 0);
    // replaying a finished job creates nothing
    await processNextBatch(fx.T, job.id, fake, { batchSize: 3, rowConcurrency: 1 });
    assert.equal(await withTenantContext(fx.T, (tx) => tx.product.count({ where: { tenantId: fx.T, name: { startsWith: "CFA Product" } } })), 7);
  });
} finally {
  dead = false;
  await H.purgeAll(fx.T).catch((e) => console.log("purge", String(e).slice(0, 150)));
  const left = await prisma.tenant.count({ where: { id: fx.T } });
  console.log("tenants left:", left, "failures:", failures);
  await prisma.$disconnect();
  process.exit(failures || left ? 1 : 0);
}
