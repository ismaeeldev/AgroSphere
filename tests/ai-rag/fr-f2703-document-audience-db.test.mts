// F-2703 regression (real Neon, THROWAWAY tenant, purged): a staff-only document is never returned to the customer chatbot, by either the
// vector or the hybrid retrieval; flipping the audience takes effect on the very next query; new documents default to private.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/ai-rag/fr-f2703-document-audience-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { retrieveRelevantChunks } = await import("../../lib/rag/retrieve");
const { hybridCandidates } = await import("../../lib/rag/hybrid");
const { createDocumentRow } = await import("../../lib/rag/db");

const T = await createTenant(`f2703-${run}`, "business", `f2703 ${run}`);
const user = await withTenantContext(T, (tx) => tx.user.create({ data: { email: `f2703-${run}@example.test`, name: "f2703", passwordHash: "x", tenantId: T, roles: ["tenant_owner"] }, select: { id: true } }));

// One shared direction so both documents match every query equally: only the audience filter can tell them apart.
const vec = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));
const literal = `[${vec.join(",")}]`;
const KEYWORD = "marginquokka";

async function addDoc(fileName: string, audience: "customer" | "staff"): Promise<string> {
  return withTenantContext(T, async (tx) => {
    const d = await tx.tenantDocument.create({ data: { tenantId: T, fileName, fileUrl: "https://example.invalid/x", status: "ready", uploadedBy: user.id, audience, embeddingModel: null }, select: { id: true } });
    await tx.$executeRaw`INSERT INTO "DocumentChunk" (id, "documentId", "tenantId", content, "chunkIndex", metadata, embedding)
      VALUES (${`c-${d.id}`}, ${d.id}, ${T}, ${`The ${KEYWORD} for ${fileName} is twenty two percent`}, 0, '{}'::jsonb, ${literal}::vector)`;
    return d.id;
  });
}

after(async () => {
  await purgeTenant(T);
  await prisma.$disconnect();
});

describe("F-2703 document audience (real retrieval)", () => {
  it("vector retrieval returns the customer document and NEVER the staff-only one", async () => {
    await addDoc("public-guide.pdf", "customer");
    await addDoc("dealer-price-list.pdf", "staff");
    const rows = await retrieveRelevantChunks(T, vec, { limit: 10, minScore: 0 });
    const names = rows.map((r) => r.fileName);
    assert.ok(names.includes("public-guide.pdf"), `customer doc must be retrievable: ${JSON.stringify(names)}`);
    assert.ok(!names.includes("dealer-price-list.pdf"), `staff doc leaked to customers: ${JSON.stringify(names)}`);
  });

  it("hybrid retrieval (vector + full-text lists) also excludes the staff-only document", async () => {
    const r = await hybridCandidates(T, vec, KEYWORD, {});
    const text = JSON.stringify(r);
    assert.ok(/public-guide\.pdf/.test(text), "customer doc must appear");
    assert.ok(!/dealer-price-list\.pdf/.test(text), "staff doc leaked through hybrid retrieval");
  });

  it("flipping the audience takes effect on the very next query, both ways", async () => {
    const staffDoc = await withTenantContext(T, (tx) => tx.tenantDocument.findFirstOrThrow({ where: { tenantId: T, fileName: "dealer-price-list.pdf" }, select: { id: true } }));
    await withTenantContext(T, (tx) => tx.tenantDocument.update({ where: { id: staffDoc.id }, data: { audience: "customer" } }));
    assert.ok((await retrieveRelevantChunks(T, vec, { limit: 10, minScore: 0 })).some((r) => r.fileName === "dealer-price-list.pdf"), "now customer-visible");
    await withTenantContext(T, (tx) => tx.tenantDocument.update({ where: { id: staffDoc.id }, data: { audience: "staff" } }));
    assert.ok(!(await retrieveRelevantChunks(T, vec, { limit: 10, minScore: 0 })).some((r) => r.fileName === "dealer-price-list.pdf"), "hidden again");
  });

  it("a staff-only document makes the customer answer 'nothing found' when it is the only one", async () => {
    const solo = await createTenant(`f2703b-${run}`, "business", `f2703b ${run}`);
    try {
      const u = await withTenantContext(solo, (tx) => tx.user.create({ data: { email: `f2703b-${run}@example.test`, name: "b", passwordHash: "x", tenantId: solo, roles: ["tenant_owner"] }, select: { id: true } }));
      await withTenantContext(solo, async (tx) => {
        const d = await tx.tenantDocument.create({ data: { tenantId: solo, fileName: "internal-sop.pdf", fileUrl: "https://example.invalid/y", status: "ready", uploadedBy: u.id, audience: "staff" }, select: { id: true } });
        await tx.$executeRaw`INSERT INTO "DocumentChunk" (id, "documentId", "tenantId", content, "chunkIndex", metadata, embedding) VALUES (${`c-${d.id}`}, ${d.id}, ${solo}, 'Margin 22 percent', 0, '{}'::jsonb, ${literal}::vector)`;
      });
      assert.equal((await retrieveRelevantChunks(solo, vec, { limit: 10, minScore: 0 })).length, 0);
    } finally {
      await purgeTenant(solo);
    }
  });

  it("new documents created without a choice are PRIVATE (staff)", async () => {
    const id = await createDocumentRow(T, { fileName: "no-choice.pdf", fileUrl: "https://example.invalid/z", uploadedBy: user.id, fileSizeBytes: 10 });
    const row = await withTenantContext(T, (tx) => tx.tenantDocument.findUniqueOrThrow({ where: { id }, select: { audience: true } }));
    assert.equal(row.audience, "staff");
  });

  it("the database refuses any audience other than customer/staff", async () => {
    await assert.rejects(() => withTenantContext(T, (tx) => tx.$executeRaw`UPDATE "TenantDocument" SET audience = 'public' WHERE "tenantId" = ${T}`));
  });
});
