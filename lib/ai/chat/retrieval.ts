import { retrieveRelevantChunks } from "@/lib/rag/retrieve";
import { RETRIEVAL_MIN_SIMILARITY, RETRIEVAL_TOP_K } from "./constants";
import type { RetrievedChunk } from "./prompt";

// THIN ADAPTER over Module 11.1's lib/rag/retrieve.ts (retrieveRelevantChunks). That function owns the SQL:
// raw pgvector cosine search inside withTenantContext (RLS applies to the raw query), explicit
// WHERE tenantId on BOTH DocumentChunk and TenantDocument, status = 'ready' only, and no cache (a deleted
// document vanishes from the next query). This file only (1) maps its row shape to the chat prompt's,
// (2) applies the relevance floor so an off-topic question retrieves NOTHING (-> no Sources row, honest
// "I don't have specific information" fallback) instead of citing the nearest irrelevant chunk.

export type RetrieveFn = (tenantId: string, queryEmbedding: number[]) => Promise<RetrievedChunk[]>;

export const retrieveTenantChunks: RetrieveFn = async (tenantId, queryEmbedding) => {
  const rows = await retrieveRelevantChunks(tenantId, queryEmbedding, RETRIEVAL_TOP_K);
  return rows
    .filter((r) => r.score >= RETRIEVAL_MIN_SIMILARITY)
    .map((r) => ({
      id: r.id,
      documentId: r.documentId,
      documentName: r.fileName,
      content: r.content,
      similarity: r.score,
    }));
};
