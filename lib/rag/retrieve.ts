import { EMBEDDING_MODEL } from "@/lib/rag/constants";
import { withTenantContext } from "@/lib/auth-db";
import { estimateTokens } from "./chunking";
import { toVectorLiteral } from "./embeddings";

export interface RetrievedChunk {
  id: string;
  documentId: string;
  fileName: string;
  content: string;
  score: number; // cosine similarity, 1 = identical
  pageStart?: number | null;
  pageEnd?: number | null;
  sectionTitle?: string | null;
}

export interface RetrieveOptions {
  /** Final result cap (default 5, hard max 20). */
  limit?: number;
  /** Drop candidates below this cosine similarity. Default 0 (callers such as 11.2 apply their own floor). */
  minScore?: number;
  /** Hard cap on the summed token estimate of returned chunks (default 3500). */
  maxContextTokens?: number;
  /** At most this many chunks from one document (default 3) - cheap diversity. */
  perDocumentCap?: number;
  /** Per-query timeout (default 3000 ms). */
  timeoutMs?: number;
}

/** Near-duplicate key: same opening text means the same passage (overlap, repeated boilerplate). */
const dupKey = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 160);

/**
 * Tenant-scoped nearest-chunk retrieval over `ready` documents only (pending_review, flagged,
 * rejected, failed and processing documents are never retrievable). NO cache: every call reads
 * the database, so a deleted document disappears from the very next query.
 *
 * Scale: served by the HNSW cosine index (DocumentChunk_embedding_idx). Because the tenant/status
 * filters are applied after the index scan, iterative scan is enabled (pgvector 0.8) and ef_search
 * raised so filtered queries still return enough rows; the candidate set is bounded (4x limit, max 80).
 * Stability: statement_timeout per query, and ANY failure degrades to an empty list (callers answer
 * honestly that no documents matched) instead of throwing.
 */
export async function retrieveRelevantChunks(
  tenantId: string,
  queryEmbedding: number[],
  limitOrOpts: number | RetrieveOptions = 5,
): Promise<RetrievedChunk[]> {
  const o: RetrieveOptions = typeof limitOrOpts === "number" ? { limit: limitOrOpts } : limitOrOpts;
  const limit = Math.max(1, Math.min(o.limit ?? 5, 20));
  const candidates = Math.min(80, limit * 4);
  const timeoutMs = Math.max(500, Math.min(o.timeoutMs ?? 3000, 10_000));
  const maxTokens = o.maxContextTokens ?? 3500;
  const perDoc = o.perDocumentCap ?? 3;
  const minScore = o.minScore ?? 0;
  try {
    const literal = toVectorLiteral(queryEmbedding);
    const rows = await withTenantContext(tenantId, async (tx) => {
      // set_config(..., true) is transaction-local; unknown custom GUCs never error.
      await tx.$executeRaw`SELECT set_config('statement_timeout', ${`${timeoutMs}ms`}, true), set_config('hnsw.ef_search', '100', true), set_config('hnsw.iterative_scan', 'relaxed_order', true)`;
      return tx.$queryRaw<RetrievedChunk[]>`
        SELECT c.id, c."documentId", d."fileName", c.content,
               (1 - (c.embedding <=> ${literal}::vector))::float8 AS score,
               c."pageStart", c."pageEnd", c."sectionTitle"
        FROM "DocumentChunk" c
        JOIN "TenantDocument" d ON d.id = c."documentId"
        WHERE c."tenantId" = ${tenantId} AND d."tenantId" = ${tenantId}
          AND d.status = 'ready' AND d.audience = 'customer' AND c.embedding IS NOT NULL
          AND (d."embeddingModel" IS NULL OR d."embeddingModel" = ${EMBEDDING_MODEL})
        ORDER BY c.embedding <=> ${literal}::vector
        LIMIT ${candidates}`;
    });
    rows.sort((a, b) => b.score - a.score);
    const out: RetrievedChunk[] = [];
    const seen = new Set<string>();
    const perDocCount = new Map<string, number>();
    let tokens = 0;
    for (const r of rows) {
      if (r.score < minScore) continue;
      const k = dupKey(r.content);
      if (seen.has(k) || (perDocCount.get(r.documentId) ?? 0) >= perDoc) continue;
      const t = estimateTokens(r.content);
      if (out.length && tokens + t > maxTokens) continue;
      seen.add(k);
      perDocCount.set(r.documentId, (perDocCount.get(r.documentId) ?? 0) + 1);
      tokens += t;
      out.push(r);
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    console.error("[rag] retrieval failed, degrading to no context:", (err as Error).message);
    return [];
  }
}
