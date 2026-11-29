import { withTenantContext } from "@/lib/auth-db";
import type { DocumentStatus } from "@prisma/client";
import { DOCUMENTS_PAGE_SIZE } from "./constants";
import { friendlyFailure } from "./errors";
import { EMBEDDING_MODEL } from "./constants";
import { isDocumentAudience, type DocumentAudience } from "./audience";

export interface DocumentRowDTO {
  id: string;
  fileName: string;
  status: DocumentStatus;
  createdAt: string;
  chunkCount: number | null; // null while processing
  rejectionReason: string | null;
  failureReason: string | null; // friendly copy, never a raw error
  fileSizeBytes: number;
  pagesTotal: number | null;
  pagesDone: number;
  chunksStored: number;
  chunksEmbedded: number;
  /** The document was embedded with a different model than the current one: it is hidden from answers until re-indexed. */
  needsReindex: boolean;
  /** F-2703: who may see answers drawn from this document. */
  audience: DocumentAudience;
}

export interface DocumentsPage {
  documents: DocumentRowDTO[];
  nextCursor: string | null;
}

interface Row {
  id: string;
  fileName: string;
  status: DocumentStatus;
  createdAt: Date;
  rejectionReason: string | null;
  failureReason: string | null;
  fileSizeBytes: number;
  pagesTotal: number | null;
  pagesDone: number;
  chunksStored: number;
  chunksEmbedded: number;
  needsReindex: boolean;
  audience: string;
}

/** Cursor = "<createdAt ISO>|<id>" (keyset pagination on the (tenantId, createdAt, id) index). */
export function parseCursor(cursor: string | null | undefined): { at: Date; id: string } | null {
  const m = /^(\d{4}-[^|]+)\|([\w-]+)$/.exec(cursor ?? "");
  const at = m ? new Date(m[1]) : null;
  return m && at && !Number.isNaN(at.getTime()) ? { at, id: m[2] } : null;
}

export async function listDocuments(tenantId: string, opts: { cursor?: string | null; limit?: number } = {}): Promise<DocumentsPage> {
  const limit = Math.max(1, Math.min(opts.limit ?? DOCUMENTS_PAGE_SIZE, 100));
  const cur = parseCursor(opts.cursor);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<Row[]>`
      SELECT d.id, d."fileName", d.audience, d.status, d."createdAt", d."rejectionReason", d."failureReason", d."fileSizeBytes",
             d."pagesTotal", d."pagesDone", (d."embeddingModel" IS NOT NULL AND d."embeddingModel" <> ${EMBEDDING_MODEL}) AS "needsReindex",
             COALESCE(c.stored, 0)::int AS "chunksStored", COALESCE(c.embedded, 0)::int AS "chunksEmbedded"
      FROM "TenantDocument" d
      LEFT JOIN LATERAL (
        SELECT count(*) AS stored, count(embedding) AS embedded FROM "DocumentChunk" k WHERE k."documentId" = d.id AND k."tenantId" = ${tenantId}
      ) c ON true
      WHERE d."tenantId" = ${tenantId}
        AND (${cur?.at ?? null}::timestamp IS NULL OR (d."createdAt", d.id) < (${cur?.at ?? null}::timestamp, ${cur?.id ?? null}::text))
      ORDER BY d."createdAt" DESC, d.id DESC
      LIMIT ${limit + 1}`,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    documents: page.map((d) => ({
      id: d.id,
      fileName: d.fileName,
      status: d.status,
      createdAt: d.createdAt.toISOString(),
      chunkCount: d.status === "processing" ? null : d.chunksStored,
      rejectionReason: d.rejectionReason,
      failureReason: d.status === "failed" ? friendlyFailure(d.failureReason) : null,
      fileSizeBytes: d.fileSizeBytes,
      pagesTotal: d.pagesTotal,
      pagesDone: d.pagesDone,
      chunksStored: d.chunksStored,
      chunksEmbedded: d.chunksEmbedded,
      needsReindex: d.needsReindex === true,
      audience: isDocumentAudience(d.audience) ? d.audience : "customer",
    })),
    nextCursor: rows.length > limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null,
  };
}
