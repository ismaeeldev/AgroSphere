import { estimateTokens } from "./chunking";
import { hybridCandidates, type HybridCandidate, type HybridResult } from "./hybrid";
import { rewriteQuery, type RewriteDeps, type RewriteResult, type Turn } from "./query-rewrite";
import { rerankCandidates, scoreCandidate, type ScoredCandidate } from "./rerank";

// Module 11 rg1 - the improved retrieval pipeline: (query rewrite) -> hybrid candidates (vector + FTS, RRF k=60, ~30 per list)
// -> relevance gate -> deterministic rerank to 4-6 -> prompt-ready chunks. THROWS on a database failure so that the caller can
// fall back to the current retrieval (lib/ai/chat/retrieval.ts logs and falls back).

export const V2_MIN_COSINE = 0.3; // same floor as v1: an off-topic question must retrieve nothing
export const V2_LEXICAL_MIN_OVERLAP = 0.5; // a full-text hit needs half of the query's content terms (any cosine)

export interface V2Chunk {
  id: string;
  documentId: string;
  fileName: string;
  content: string;
  score: number; // rerank score (relative)
  cosine: number;
  title: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  vectorRank?: number;
  ftsRank?: number;
}

export interface V2Trace {
  rewrite: Pick<RewriteResult, "rewritten" | "reason" | "costUsd" | "ms">;
  usedFts: boolean;
  candidates: number;
  eligible: number;
  returned: number;
  dbMs: number;
  totalMs: number;
}

export interface V2Input {
  tenantId: string;
  query: string;
  /** Embedding of the ORIGINAL query (already paid for by the caller). */
  embedding: number[];
  history?: Turn[];
  /** Embeds a (rewritten) query; usually the tenant-keyed cached embedder. Required for rewrites to take effect. */
  embedQuery?: (text: string) => Promise<number[]>;
  rewrite?: RewriteDeps | null;
  limit?: number;
  minCosine?: number;
  perList?: number;
  maxContextTokens?: number;
  timeoutMs?: number;
  /** Test seam: replaces the SQL call. */
  candidatesFn?: (tenantId: string, embedding: number[], queryText: string) => Promise<HybridResult>;
  rerankFn?: typeof rerankCandidates;
}

export function isEligible(c: HybridCandidate, query: string, minCosine = V2_MIN_COSINE): boolean {
  if (c.cosine >= minCosine) return true;
  if (c.ftsRank === undefined) return false;
  return scoreCandidate(query, c).overlap >= V2_LEXICAL_MIN_OVERLAP; // exact names/doses must surface even when the embedding is weak
}

export async function retrieveV2(input: V2Input): Promise<{ chunks: V2Chunk[]; trace: V2Trace }> {
  const t0 = Date.now();
  let query = input.query;
  let embedding = input.embedding;
  let rw: RewriteResult = { query, rewritten: false, reason: "no_history", costUsd: 0, ms: 0 };
  if (input.rewrite && input.history?.length) {
    rw = await rewriteQuery(input.query, input.history, input.rewrite);
    if (rw.rewritten && input.embedQuery) {
      try {
        embedding = await input.embedQuery(rw.query);
        query = rw.query;
      } catch {
        rw = { ...rw, rewritten: false, reason: "llm_failed" }; // could not embed the rewrite: keep the original query + embedding
      }
    } else if (rw.rewritten) {
      rw = { ...rw, rewritten: false, reason: "llm_failed" };
    }
  }
  const t1 = Date.now();
  const run = input.candidatesFn ?? ((tid, emb, q) => hybridCandidates(tid, emb, q, { perList: input.perList, timeoutMs: input.timeoutMs }));
  const hybrid = await run(input.tenantId, embedding, query);
  const dbMs = Date.now() - t1;
  const minCosine = input.minCosine ?? V2_MIN_COSINE;
  const eligible = hybrid.candidates.filter((c) => isEligible(c, query, minCosine));
  const ranked = (input.rerankFn ?? rerankCandidates)(query, eligible, hybrid.nearDuplicates, { limit: input.limit });
  const out: V2Chunk[] = [];
  const maxTokens = input.maxContextTokens ?? 3500;
  let tokens = 0;
  const perDoc = new Map<string, number>();
  for (const r of ranked as ScoredCandidate[]) {
    if ((perDoc.get(r.documentId) ?? 0) >= 3) continue;
    const t = estimateTokens(r.content);
    if (out.length && tokens + t > maxTokens) continue;
    tokens += t;
    perDoc.set(r.documentId, (perDoc.get(r.documentId) ?? 0) + 1);
    out.push({
      id: r.id,
      documentId: r.documentId,
      fileName: r.fileName,
      content: r.content,
      score: r.score,
      cosine: r.cosine,
      title: r.title,
      pageStart: r.pageStart,
      pageEnd: r.pageEnd,
      sectionTitle: r.sectionTitle,
      vectorRank: r.vectorRank,
      ftsRank: r.ftsRank,
    });
  }
  return {
    chunks: out,
    trace: {
      rewrite: { rewritten: rw.rewritten, reason: rw.reason, costUsd: rw.costUsd, ms: rw.ms },
      usedFts: hybrid.usedFts,
      candidates: hybrid.candidates.length,
      eligible: eligible.length,
      returned: out.length,
      dbMs,
      totalMs: Date.now() - t0,
    },
  };
}
