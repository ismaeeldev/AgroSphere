import { retrieveRelevantChunks } from "@/lib/rag/retrieve";
import { ragV2Enabled } from "@/lib/rag/flag";
import { retrieveV2, type V2Input, type V2Trace } from "@/lib/rag/retrieve-v2";
import { rewriteQuery, type RewriteDeps, type Turn } from "@/lib/rag/query-rewrite";
import { openAiRewriteLlm } from "@/lib/rag/query-rewrite-llm";
import { RETRIEVAL_MIN_SIMILARITY, RETRIEVAL_TOP_K } from "./constants";
import type { RetrievedChunk } from "./prompt";

// THIN ADAPTER over Module 11.1's lib/rag/retrieve.ts (retrieveRelevantChunks). That function owns the SQL:
// raw pgvector cosine search inside withTenantContext (RLS applies to the raw query), explicit
// WHERE tenantId on BOTH DocumentChunk and TenantDocument, status = 'ready' only, and no cache (a deleted
// document vanishes from the next query). This file only (1) maps its row shape to the chat prompt's,
// (2) applies the relevance floor so an off-topic question retrieves NOTHING (-> no Sources row, honest
// "I don't have specific information" fallback) instead of citing the nearest irrelevant chunk.
//
// rg1: tenants on the RAG_V2 flag (lib/rag/flag.ts) get hybrid search + rerank + query rewriting (lib/rag/retrieve-v2.ts).
// ANY error in that path is logged (no query text, no PII) and the CURRENT retrieval below answers instead.

/** Per-request context the service passes along. Everything is optional: callers that pass nothing get the current behaviour. */
export interface RetrieveCtx {
  /** The farmer's current message (used for full-text search, reranking and rewriting). */
  query?: string;
  /** Prior turns of this session, oldest first (used for query rewriting only). */
  history?: Turn[];
  /** Tenant-keyed (cached) embedding of arbitrary text; used for rewritten queries. */
  embed?: (text: string) => Promise<number[]>;
  /** Reserve cost against the tenant daily cap (counts the rewrite call). */
  reserveBudget?: (costUsd: number) => Promise<boolean>;
}

export type RetrieveFn = (tenantId: string, queryEmbedding: number[], ctx?: RetrieveCtx) => Promise<RetrievedChunk[]>;

/** Test seams (unused in production). */
export const __v2Hooks: {
  rewriteLlm: RewriteDeps["llm"];
  onTrace?: (t: V2Trace) => void;
  candidatesFn?: V2Input["candidatesFn"];
  rerankFn?: V2Input["rerankFn"];
} = { rewriteLlm: openAiRewriteLlm };

async function retrieveCurrent(tenantId: string, queryEmbedding: number[]): Promise<RetrievedChunk[]> {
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
}

export const retrieveTenantChunks: RetrieveFn = async (tenantId, queryEmbedding, ctx) => {
  if (ctx?.query && ragV2Enabled(tenantId)) {
    try {
      const { chunks, trace } = await retrieveV2({
        tenantId,
        query: ctx.query,
        embedding: queryEmbedding,
        history: ctx.history,
        embedQuery: ctx.embed,
        rewrite: ctx.history?.length ? { llm: __v2Hooks.rewriteLlm, reserve: ctx.reserveBudget } : null,
        limit: 5,
        candidatesFn: __v2Hooks.candidatesFn,
        rerankFn: __v2Hooks.rerankFn,
      });
      __v2Hooks.onTrace?.(trace);
      console.info(
        `[rag-v2] ok returned=${trace.returned} candidates=${trace.candidates} eligible=${trace.eligible} fts=${trace.usedFts} rewrite=${trace.rewrite.reason}${trace.rewrite.rewritten ? "(applied)" : ""} db=${trace.dbMs}ms total=${trace.totalMs}ms`,
      );
      return chunks.map((c) => ({
        id: c.id,
        documentId: c.documentId,
        documentName: c.fileName,
        content: c.content,
        similarity: c.cosine,
        title: c.title,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
        sectionTitle: c.sectionTitle,
      }));
    } catch (err) {
      // Log only the error class/code: messages can embed query text or vectors.
      const e = err as { name?: string; code?: string };
      console.error(`[rag-v2] failed, falling back to current retrieval: ${e?.name ?? "Error"} ${e?.code ?? ""}`.trim());
    }
  }
  // F-2774: a follow-up ("and for 2 acres?") is rewritten with the chat history before the plain retrieval too, so it is not
  // answered "not found". Only when the rewrite applies; any failure keeps the original query.
  if (ctx?.query && ctx.history?.length && ctx.embed) {
    try {
      const rw = await rewriteQuery(ctx.query, ctx.history, { llm: __v2Hooks.rewriteLlm, reserve: ctx.reserveBudget });
      if (rw.rewritten) return retrieveCurrent(tenantId, await ctx.embed(rw.query));
    } catch {
      /* keep the original embedding */
    }
  }
  return retrieveCurrent(tenantId, queryEmbedding);
};
