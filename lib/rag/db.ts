import type { DocumentStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import type { PipelineStep } from "./constants";
import { toVectorLiteral } from "./embeddings";
import { createModerationItemTx } from "@/lib/moderation/items";

// Every query here runs inside withTenantContext: TenantDocument/DocumentChunk are RLS-scoped
// (FORCE ROW LEVEL SECURITY, app_user), and each query additionally filters by tenantId so a
// wrong documentId from another tenant can never match even before RLS is considered.

export async function createDocumentRow(
  tenantId: string,
  input: { fileName: string; fileUrl: string; uploadedBy: string; fileSizeBytes: number },
): Promise<string> {
  return withTenantContext(tenantId, async (tx) => {
    const doc = await tx.tenantDocument.create({
      data: { tenantId, status: "processing", ...input },
      select: { id: true },
    });
    await tx.tenant.update({ where: { id: tenantId }, data: { storageUsedBytes: { increment: input.fileSizeBytes } } });
    return doc.id;
  });
}

export async function getDocument(tenantId: string, documentId: string) {
  return withTenantContext(tenantId, (tx) => tx.tenantDocument.findFirst({ where: { id: documentId, tenantId } }));
}

export async function setLastStep(tenantId: string, documentId: string, step: PipelineStep): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.$executeRaw`UPDATE "TenantDocument" SET "lastProcessedStep" = ${step}, "progressAt" = now() WHERE id = ${documentId} AND "tenantId" = ${tenantId}`,
  );
}

/** Real progress for the UI + heartbeat for the stuck-document sweeper. */
export async function setProgress(tenantId: string, documentId: string, p: { pagesTotal?: number; pagesDone?: number }): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.$executeRaw`UPDATE "TenantDocument" SET "pagesTotal" = COALESCE(${p.pagesTotal ?? null}::int, "pagesTotal"), "pagesDone" = COALESCE(${p.pagesDone ?? null}::int, "pagesDone"), "progressAt" = now() WHERE id = ${documentId} AND "tenantId" = ${tenantId}`,
  );
}

export async function countDocuments(tenantId: string): Promise<number> {
  return withTenantContext(tenantId, (tx) => tx.tenantDocument.count({ where: { tenantId } }));
}
export async function countRecentUploads(tenantId: string, sinceMs: number): Promise<number> {
  return withTenantContext(tenantId, (tx) => tx.tenantDocument.count({ where: { tenantId, createdAt: { gte: new Date(Date.now() - sinceMs) } } }));
}
export async function tenantPlan(tenantId: string): Promise<string> {
  const rows = await withTenantContext(tenantId, (tx) => tx.$queryRaw<{ plan: string }[]>`SELECT plan::text AS plan FROM "Tenant" WHERE id = ${tenantId}`);
  return rows[0]?.plan ?? "startup";
}

/** Processing documents with no progress heartbeat for `minutes`. */
export async function findStaleProcessing(tenantId: string, minutes: number): Promise<{ id: string }[]> {
  return withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TenantDocument" WHERE "tenantId" = ${tenantId} AND status = 'processing' AND "progressAt" < now() - make_interval(mins => ${minutes}::int) LIMIT 50`,
  );
}

/** Retry idempotent bulk writes when the remote DB is slow enough to expire the interactive transaction (P2028/P2034). */
async function retryTxExpiry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      const code = (e as { code?: string })?.code;
      if (i >= attempts || (code !== "P2028" && code !== "P2034")) throw e;
      await new Promise((r) => setTimeout(r, 250 * i));
    }
  }
}

export async function insertChunkBatch(
  tenantId: string,
  documentId: string,
  chunks: { index: number; content: string; pageStart?: number | null; pageEnd?: number | null; sectionTitle?: string | null; hash?: string | null; tokenCount?: number | null }[],
): Promise<number> {
  if (!chunks.length) return 0;
  return retryTxExpiry(() => withTenantContext(tenantId, async (tx) => {
    const ids = chunks.map(() => crypto.randomUUID());
    // ON CONFLICT (any unique index: position OR content hash) makes a replayed/retried insert a
    // no-op instead of a duplicate chunk, and drops identical chunks within one document.
    return tx.$executeRaw`
      INSERT INTO "DocumentChunk" ("id", "documentId", "tenantId", "content", "chunkIndex", "pageStart", "pageEnd", "sectionTitle", "contentHash", "tokenCount")
      SELECT v.id, ${documentId}, ${tenantId}, v.content, v.idx, v.ps, v.pe, v.sec, v.h, v.tc
      FROM unnest(${ids}::text[], ${chunks.map((c) => c.content)}::text[], ${chunks.map((c) => c.index)}::int[],
                  ${chunks.map((c) => c.pageStart ?? null)}::int[], ${chunks.map((c) => c.pageEnd ?? null)}::int[],
                  ${chunks.map((c) => c.sectionTitle ?? null)}::text[], ${chunks.map((c) => c.hash ?? null)}::text[], ${chunks.map((c) => c.tokenCount ?? null)}::int[])
           AS v(id, content, idx, ps, pe, sec, h, tc)
      ON CONFLICT DO NOTHING`;
  }));
}

export async function countChunks(tenantId: string, documentId: string): Promise<{ total: number; unembedded: number }> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ total: bigint; unembedded: bigint }[]>`
      SELECT count(*)::bigint AS total, count(*) FILTER (WHERE embedding IS NULL)::bigint AS unembedded
      FROM "DocumentChunk" WHERE "documentId" = ${documentId} AND "tenantId" = ${tenantId}`,
  );
  return { total: Number(rows[0]?.total ?? 0), unembedded: Number(rows[0]?.unembedded ?? 0) };
}

export async function pendingChunks(tenantId: string, documentId: string, limit: number) {
  return withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ id: string; content: string; chunkIndex: number }[]>`
      SELECT id, content, "chunkIndex" FROM "DocumentChunk"
      WHERE "documentId" = ${documentId} AND "tenantId" = ${tenantId} AND embedding IS NULL
      ORDER BY "chunkIndex" LIMIT ${limit}`,
  );
}

export async function saveEmbeddings(
  tenantId: string,
  documentId: string,
  rows: { id: string; vector: number[] }[],
): Promise<number> {
  if (!rows.length) return 0;
  return retryTxExpiry(() => withTenantContext(tenantId, async (tx) => {
    const n = await tx.$executeRaw`
      UPDATE "DocumentChunk" c SET embedding = v.e::vector
      FROM unnest(${rows.map((r) => r.id)}::text[], ${rows.map((r) => toVectorLiteral(r.vector))}::text[]) AS v(id, e)
      WHERE c.id = v.id AND c."documentId" = ${documentId} AND c."tenantId" = ${tenantId} AND c.embedding IS NULL`;
    await tx.$executeRaw`UPDATE "TenantDocument" SET "progressAt" = now() WHERE id = ${documentId} AND "tenantId" = ${tenantId}`;
    return n;
  }));
}

export async function sampleDocumentText(tenantId: string, documentId: string, maxChars: number): Promise<string> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.documentChunk.findMany({
      where: { documentId, tenantId },
      orderBy: { chunkIndex: "asc" },
      select: { content: true },
      take: 60,
    }),
  );
  return rows.map((r) => r.content).join("\n\n").slice(0, maxChars);
}

export async function markFailed(tenantId: string, documentId: string, reason: string): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    // Only a still-processing document can fail; never overwrite ready/rejected/etc.
    tx.tenantDocument.updateMany({
      where: { id: documentId, tenantId, status: "processing" },
      data: { status: "failed", failureReason: reason.slice(0, 500) },
    }),
  );
}

/** failed -> processing for Retry. Returns false when the row is not in `failed` (stale click, double click). */
export async function markProcessingForRetry(tenantId: string, documentId: string): Promise<boolean> {
  const res = await withTenantContext(tenantId, (tx) =>
    tx.tenantDocument.updateMany({
      where: { id: documentId, tenantId, status: "failed" },
      data: { status: "processing", failureReason: null },
    }),
  );
  return res.count === 1;
}

export interface ModerationDecision {
  status: Extract<DocumentStatus, "ready" | "pending_review" | "flagged">;
  firstDocument: boolean;
}

/**
 * Final pipeline step. Reads Tenant.hasReviewedAiContent with SELECT ... FOR UPDATE inside the
 * same transaction that writes the document status and flips the flag, so two concurrent first
 * documents serialize on the Tenant row: exactly one sees `false` (-> pending_review and sets the
 * flag), the other waits for the lock, then sees `true` (-> ready). A plain read here would let
 * both pass the gate. The classifier result is passed in (computed BEFORE taking the lock so the
 * lock is never held across an LLM call); a flagged result sets `flagged` and never touches the flag.
 * Idempotent: a document that already left `processing` is returned unchanged.
 */
export async function decideModerationStatus(
  tenantId: string,
  documentId: string,
  scan: { flagged: boolean; score: number; reason?: string },
): Promise<ModerationDecision | null> {
  return withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ hasReviewedAiContent: boolean }[]>`
      SELECT "hasReviewedAiContent" FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    if (!locked.length) throw new Error("Tenant not found for moderation decision.");
    const doc = await tx.tenantDocument.findFirst({ where: { id: documentId, tenantId }, select: { status: true } });
    if (!doc) return null;
    if (doc.status !== "processing") return { status: doc.status as ModerationDecision["status"], firstDocument: false };

    const score = Math.min(1, Math.max(0, scan.score)); // 11.4: moderationScore is a 0..1 fraction
    let status: ModerationDecision["status"];
    let firstDocument = false;
    if (scan.flagged) {
      status = "flagged";
    } else if (!locked[0].hasReviewedAiContent) {
      status = "pending_review";
      firstDocument = true;
      await tx.tenant.update({ where: { id: tenantId }, data: { hasReviewedAiContent: true } });
    } else {
      status = "ready";
    }
    await tx.tenantDocument.update({
      where: { id: documentId },
      data: { status, moderationScore: score, lastProcessedStep: "moderationScan" },
    });
    // Module 11.4: pending_review / flagged documents enter the human review queue in the SAME transaction.
    if (status === "pending_review" || status === "flagged") {
      await createModerationItemTx(tx, {
        tenantId,
        contentType: "document",
        status,
        reason: scan.reason || (status === "pending_review" ? "First document from this workspace: pre-publish review." : "Flagged by the safety scan."),
        score: Math.min(1, Math.max(0, scan.score)),
        documentId,
      });
    }
    return { status, firstDocument };
  });
}

export async function deleteDocumentRow(tenantId: string, documentId: string) {
  return withTenantContext(tenantId, async (tx) => {
    const doc = await tx.tenantDocument.findFirst({ where: { id: documentId, tenantId } });
    if (!doc) return { kind: "not_found" as const };
    if (doc.status === "processing") return { kind: "processing" as const };
    // ON DELETE CASCADE on DocumentChunk.documentId removes the chunks in the same statement.
    await tx.tenantDocument.delete({ where: { id: documentId } });
    await tx.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = GREATEST(0, "storageUsedBytes" - ${doc.fileSizeBytes}) WHERE id = ${tenantId}`;
    return { kind: "deleted" as const, fileUrl: doc.fileUrl };
  });
}
