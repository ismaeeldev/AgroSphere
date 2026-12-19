// Module 11.1/11.4: deleting the tenant's only pending_review document releases hasReviewedAiContent, so the next upload is
// reviewed again. Real dev DB, throwaway tenant tag r11b (removed at the end). Run: npx tsx --env-file=.env.local tests/ai-rag/module11-flag-release-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import * as db from "../../lib/rag/db";
import { runDocumentPipeline, clearFileCache, type PipelineDeps, type StepApi } from "../../lib/rag/pipeline";
import type { ExtractBatch } from "../../lib/rag/extract";

const TID = `r11b_${Date.now().toString(36)}`;
const USER = process.env.R11A_USER || "dm_demo_usr_admin";
const step: StepApi = { run: (_id, fn) => fn() };
const deps: PipelineDeps = {
  fetchFile: async () => Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(32, 1)]),
  extractor: {
    async extractBatch(): Promise<ExtractBatch> {
      const text = Array.from({ length: 12 }, (_, i) => `r11b line ${i}: apply product at ${100 + i} ml per hectare after rain.`).join(" ");
      return { text, pages: [{ page: 1, text }], totalPages: 1, nextPage: null };
    },
  },
  embedder: { embed: async (xs) => xs.map(() => new Array(1536).fill(0.01)) },
  classify: async () => ({ flagged: false, score: 0.01 }),
  reserveBudget: async () => ({ allowed: true }),
};
const flag = async () => (await prisma.$queryRaw<{ f: boolean }[]>`SELECT "hasReviewedAiContent" f FROM "Tenant" WHERE id = ${TID}`)[0].f;
async function newDoc(n: string) {
  return db.createDocumentRow(TID, { fileName: `r11b-${n}.pdf`, fileUrl: "https://example.invalid/r11b", uploadedBy: USER, fileSizeBytes: 10 });
}

describe("flag release on delete (tag r11b)", () => {
  after(async () => {
    await withTenantContext(TID, async (tx) => {
      await tx.$executeRaw`DELETE FROM "TenantDocument" WHERE "tenantId" = ${TID}`;
    });
    await prisma.$executeRaw`DELETE FROM "Tenant" WHERE id = ${TID}`;
  });
  it("first document is reviewed, delete releases the flag, next upload is reviewed again", async () => {
    await prisma.$executeRaw`INSERT INTO "Tenant" (id, name, subdomain, "businessCategory", plan, status, "updatedAt") VALUES (${TID}, 'r11b', ${TID.replace(/_/g, "-")}, 'agro', 'business', 'active', now())`;
    assert.equal(await flag(), false);
    clearFileCache();
    const a = await newDoc("a");
    assert.equal((await runDocumentPipeline(step, deps, { tenantId: TID, documentId: a })).finalStatus, "pending_review");
    assert.equal(await flag(), true);
    assert.equal((await db.deleteDocumentRow(TID, a)).kind, "deleted");
    assert.equal(await flag(), false, "flag released");
    clearFileCache();
    const b = await newDoc("b");
    assert.equal((await runDocumentPipeline(step, deps, { tenantId: TID, documentId: b })).finalStatus, "pending_review", "next upload requires review");
  });
  it("deleting a pending_review doc keeps the flag when a ready document exists", async () => {
    const left = await withTenantContext(TID, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TenantDocument" WHERE "tenantId" = ${TID}`);
    // approve the pending doc (ready) then add and delete another pending one is not reachable via the pipeline; assert via the count rule
    await withTenantContext(TID, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET status = 'ready' WHERE id = ${left[0].id}`);
    await prisma.$executeRaw`UPDATE "Tenant" SET "hasReviewedAiContent" = true WHERE id = ${TID}`;
    const p = await newDoc("p");
    await withTenantContext(TID, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET status = 'pending_review' WHERE id = ${p}`);
    await db.deleteDocumentRow(TID, p);
    assert.equal(await flag(), true);
  });
});
