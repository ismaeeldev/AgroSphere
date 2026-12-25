// Module 11.1 pipeline integration on the real dev DB with FAKE extractor/embedder/classifier (no paid vendors).
// Fixture tag r11a: one TenantDocument per case on an existing Business tenant; every row is deleted at the end.
// Run: npx tsx --env-file=.env.local tests/ai-rag/module11-pipeline-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import * as db from "../../lib/rag/db";
import { runDocumentPipeline, clearFileCache, type PipelineDeps, type StepApi } from "../../lib/rag/pipeline";
import type { ExtractBatch } from "../../lib/rag/extract";
import { RagFailure } from "../../lib/rag/errors";

const T = process.env.R11A_TENANT || "cmw7mwnam0000wkulyef9fgpu";
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(64, 1)]);
const made: string[] = [];
const step: StepApi = { run: (_id, fn) => fn() };
const sentences = (p: number) => Array.from({ length: 40 }, (_, i) => `r11a page ${p} item ${i}: apply product at ${100 + i} ml per hectare after rain.`).join(" ");
const extractor = (pages = 45) => ({
  async extractBatch(_b: Buffer, _m: string, from: number): Promise<ExtractBatch> {
    const to = Math.min(pages, from + 19);
    const ps = Array.from({ length: to - from + 1 }, (_, i) => ({ page: from + i, text: `SECTION ${from + i}\n\n${sentences(from + i)}` }));
    return { text: ps.map((p) => p.text).join("\n\n"), pages: ps, totalPages: pages, nextPage: to < pages ? to + 1 : null };
  },
});
const vec = (n: number) => Array.from({ length: n }, () => new Array(1536).fill(0.01));
function deps(over: Partial<PipelineDeps> = {}): PipelineDeps {
  return {
    fetchFile: async () => PDF,
    extractor: extractor(),
    embedder: { embed: async (xs) => vec(xs.length) },
    classify: async () => ({ flagged: false, score: 0.01 }),
    reserveBudget: async () => ({ allowed: true }),
    releaseBudget: async () => undefined,
    ...over,
  };
}
async function newDoc(name: string) {
  const id = await db.createDocumentRow(T, { fileName: `r11a-${name}.pdf`, fileUrl: "https://example.invalid/r11a", uploadedBy: process.env.R11A_USER || "dm_demo_usr_admin", fileSizeBytes: 10 });
  made.push(id);
  return id;
}
const row = (id: string) => db.getDocument(T, id);
const blockBudget = { reserveBudget: async () => ({ allowed: false }) };

describe("11.1 pipeline on real DB (tag r11a)", () => {
  after(async () => {
    for (const id of made) {
      await db.markFailed(T, id, "cleanup::r11a").catch(() => undefined); // only a non-processing row can be deleted
      await db.deleteDocumentRow(T, id).catch(() => undefined);
    }
  });

  it("happy path: multi-batch, all chunks embedded, ready, re-run is a no-op", async () => {
    clearFileCache();
    const id = await newDoc("happy");
    const sizes: number[] = [];
    const r = await runDocumentPipeline(step, deps({ embedder: { embed: async (xs) => { sizes.push(xs.length); return vec(xs.length); } } }), { tenantId: T, documentId: id });
    assert.equal(r.finalStatus, "ready");
    const c = await db.countChunks(T, id);
    assert.ok(c.total > 20 && c.unembedded === 0);
    assert.ok(sizes.every((n) => n <= 64));
    const d = await row(id);
    assert.equal(d?.status, "ready");
    assert.equal(d?.lastProcessedStep, "moderationScan");
    assert.equal(d?.pagesDone, 45);
    const again = await runDocumentPipeline(step, deps(), { tenantId: T, documentId: id });
    assert.equal(again.skipped, "not_processing");
    assert.equal((await db.countChunks(T, id)).total, c.total);
  });

  it("vendor failure mid-embedding then resume: no chunk is embedded (billed) twice", async () => {
    clearFileCache();
    const id = await newDoc("resume");
    const billed: string[] = [];
    let n = 0;
    const flaky = deps({
      embedder: {
        embed: async (xs) => {
          if (++n === 2) throw Object.assign(new Error("503"), { status: 503 });
          billed.push(...xs);
          return vec(xs.length);
        },
      },
    });
    await assert.rejects(() => runDocumentPipeline(step, flaky, { tenantId: T, documentId: id }));
    const mid = await db.countChunks(T, id);
    assert.ok(mid.unembedded > 0 && mid.unembedded < mid.total, `partial ${JSON.stringify(mid)}`);
    const r = await runDocumentPipeline(step, deps({ embedder: { embed: async (xs) => { billed.push(...xs); return vec(xs.length); } } }), { tenantId: T, documentId: id });
    assert.equal(r.finalStatus, "ready");
    assert.equal(billed.length, mid.total, "every chunk paid for exactly once");
    assert.equal(new Set(billed).size, billed.length);
  });

  it("budget exhausted -> final budget failure, claims released, retry resumes", async () => {
    clearFileCache();
    const id = await newDoc("budget");
    await assert.rejects(() => runDocumentPipeline(step, deps(blockBudget), { tenantId: T, documentId: id }), (e: unknown) => e instanceof RagFailure);
    const c = await db.countChunks(T, id);
    assert.ok(c.total > 0 && c.unembedded === c.total);
    const claimed = await db.claimPendingChunks(T, id, 5);
    assert.equal(claimed.length, 5);
    await db.releaseChunkClaims(T, id, claimed.map((x) => x.id));
    await db.markFailed(T, id, "budget::x");
    assert.equal((await row(id))?.status, "failed");
    assert.equal(await db.markProcessingForRetry(T, id), true);
    assert.equal(await db.markProcessingForRetry(T, id), false);
    const r = await runDocumentPipeline(step, deps(), { tenantId: T, documentId: id });
    assert.equal(r.finalStatus, "ready");
  });

  it("concurrent claims never overlap", async () => {
    clearFileCache();
    const id = await newDoc("claim");
    await assert.rejects(() => runDocumentPipeline(step, deps(blockBudget), { tenantId: T, documentId: id }));
    const [a, b] = await Promise.all([db.claimPendingChunks(T, id, 30), db.claimPendingChunks(T, id, 30)]);
    const ids = new Set(a.map((x) => x.id));
    assert.ok(b.every((x) => !ids.has(x.id)), "no overlap between concurrent claims");
    assert.equal(a.length + b.length, Math.min(60, (await db.countChunks(T, id)).total));
  });

  it("flagged scan -> flagged (never ready); scanned-only PDF -> no_text failure", async () => {
    clearFileCache();
    const id = await newDoc("flag");
    const r = await runDocumentPipeline(step, deps({ classify: async () => ({ flagged: true, score: 0.9, reason: "r11a test" }) }), { tenantId: T, documentId: id });
    assert.equal(r.finalStatus, "flagged");
    clearFileCache();
    const id2 = await newDoc("notext");
    const empty = { async extractBatch(): Promise<ExtractBatch> { return { text: "", pages: [{ page: 1, text: "" }], totalPages: 1, nextPage: null }; } };
    await assert.rejects(() => runDocumentPipeline(step, deps({ extractor: empty }), { tenantId: T, documentId: id2 }), (e: unknown) => e instanceof RagFailure);
  });

  it("classifier outage fails closed, resumes at moderationScan only", async () => {
    clearFileCache();
    const id = await newDoc("clsdown");
    await assert.rejects(() => runDocumentPipeline(step, deps({ classify: async () => { throw new Error("down"); } }), { tenantId: T, documentId: id }));
    assert.equal((await row(id))?.status, "processing");
    const r = await runDocumentPipeline(step, deps({ extractor: { extractBatch: async () => { throw new Error("must not re-extract"); } } }), { tenantId: T, documentId: id });
    assert.equal(r.finalStatus, "ready");
  });

  it("delete cascades chunks and restores storage accounting; double delete is not_found", async () => {
    const before = await prisma.$queryRaw<{ s: bigint }[]>`SELECT "storageUsedBytes"::bigint s FROM "Tenant" WHERE id = ${T}`;
    const id = await newDoc("del");
    await db.markFailed(T, id, "x::y");
    assert.equal((await db.deleteDocumentRow(T, id)).kind, "deleted");
    assert.equal((await db.deleteDocumentRow(T, id)).kind, "not_found");
    const after = await prisma.$queryRaw<{ s: bigint }[]>`SELECT "storageUsedBytes"::bigint s FROM "Tenant" WHERE id = ${T}`;
    assert.equal(after[0].s, before[0].s);
    made.splice(made.indexOf(id), 1);
  });
});
