import { EMBEDDING_MODEL } from "@/lib/rag/constants";
import { withTenantContext } from "@/lib/auth-db";
import { toVectorLiteral } from "./embeddings";
import { buildTsQuery } from "./terms";

// Module 11 rg1 - HYBRID candidate retrieval: pgvector cosine (HNSW) + PostgreSQL full-text search ('simple' config,
// rag_fts_text() = lower + unaccent, GIN "DocumentChunk_searchVec_idx"), merged with Reciprocal Rank Fusion (k = 60).
//
// ONE database round trip: a single statement computes both ranked lists AND the near-duplicate pairs among the union
// of candidates (cosine > 0.95, computed on the vectors in SQL so no 1536-float rows travel to Node). Everything runs in
// withTenantContext (FORCE RLS applies) and ALSO filters tenantId on both tables explicitly, status = 'ready' only.

export const RRF_K = 60;
export const NEAR_DUPLICATE_COSINE = 0.95;

export interface HybridCandidate {
  id: string;
  documentId: string;
  fileName: string;
  content: string;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  title: string | null;
  keywords: string[];
  /** cosine similarity to the query (1 = identical); computed for BOTH lists. */
  cosine: number;
  /** 1-based rank in the vector list / full-text list (undefined = not in that list). */
  vectorRank?: number;
  ftsRank?: number;
  fts?: number;
  /** Reciprocal-rank-fusion score (sum over lists of 1 / (k + rank)). */
  rrf: number;
}

export interface HybridResult {
  candidates: HybridCandidate[]; // sorted by rrf desc
  nearDuplicates: Array<[string, string]>;
  usedFts: boolean;
}

/** Pure RRF over ranked id lists. Returns id -> score. */
export function rrfFuse(lists: string[][], k = RRF_K): Map<string, number> {
  const out = new Map<string, number>();
  for (const list of lists) list.forEach((id, i) => out.set(id, (out.get(id) ?? 0) + 1 / (k + i + 1)));
  return out;
}

export interface RawRow {
  id: string;
  documentId: string;
  fileName: string;
  content: string;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  title: string | null;
  keywords: string[] | null;
  cos: number;
  fts?: number;
}
export interface Raw {
  v: RawRow[];
  f: RawRow[];
  p: Array<[string, string]>;
}

export interface HybridOptions {
  /** Candidates taken from each list (default 30; the fused pool is at most 2x). */
  perList?: number;
  timeoutMs?: number;
}

/** Pure: fuse the two ranked lists and attach rrf/ranks. Exported for unit tests. */
export function fuseRaw(raw: Raw): HybridResult {
  const byId = new Map<string, HybridCandidate>();
  const mk = (r: RawRow): HybridCandidate => ({
    id: r.id,
    documentId: r.documentId,
    fileName: r.fileName,
    content: r.content,
    pageStart: r.pageStart,
    pageEnd: r.pageEnd,
    sectionTitle: r.sectionTitle,
    title: r.title,
    keywords: Array.isArray(r.keywords) ? r.keywords : [],
    cosine: Number(r.cos),
    rrf: 0,
  });
  raw.v.forEach((r, i) => {
    const c = byId.get(r.id) ?? mk(r);
    c.vectorRank = i + 1;
    byId.set(r.id, c);
  });
  raw.f.forEach((r, i) => {
    const c = byId.get(r.id) ?? mk(r);
    c.ftsRank = i + 1;
    c.fts = Number(r.fts ?? 0);
    byId.set(r.id, c);
  });
  const scores = rrfFuse([raw.v.map((r) => r.id), raw.f.map((r) => r.id)]);
  for (const c of byId.values()) c.rrf = scores.get(c.id) ?? 0;
  const candidates = [...byId.values()].sort((a, b) => b.rrf - a.rrf || b.cosine - a.cosine || a.id.localeCompare(b.id));
  return { candidates, nearDuplicates: raw.p ?? [], usedFts: raw.f.length > 0 };
}

/**
 * Throws on failure (the caller falls back to the current retrieval and logs). Never returns another tenant's rows:
 * RLS + explicit tenantId predicates on DocumentChunk and TenantDocument.
 */
export async function hybridCandidates(tenantId: string, queryEmbedding: number[], queryText: string, opts: HybridOptions = {}): Promise<HybridResult> {
  const perList = Math.max(5, Math.min(opts.perList ?? 30, 60));
  const timeoutMs = Math.max(500, Math.min(opts.timeoutMs ?? 3000, 10_000));
  const literal = toVectorLiteral(queryEmbedding);
  const tsq = buildTsQuery(queryText);
  const rows = await withTenantContext(tenantId, async (tx) => {
    await tx.$executeRaw`SELECT set_config('statement_timeout', ${`${timeoutMs}ms`}, true), set_config('hnsw.ef_search', '100', true), set_config('hnsw.iterative_scan', 'relaxed_order', true)`;
    return tx.$queryRaw<{ r: Raw }[]>`
      WITH v AS (
        SELECT c.id, c."documentId", d."fileName", c.content, c."pageStart", c."pageEnd", c."sectionTitle",
               c.metadata->>'title' AS title, c.metadata->'keywords' AS keywords,
               (1 - (c.embedding <=> ${literal}::vector))::float8 AS cos, c.embedding AS emb
        FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id = c."documentId"
        WHERE c."tenantId" = ${tenantId} AND d."tenantId" = ${tenantId} AND d.status = 'ready' AND d.audience = 'customer' AND c.embedding IS NOT NULL AND (d."embeddingModel" IS NULL OR d."embeddingModel" = ${EMBEDDING_MODEL})
        ORDER BY c.embedding <=> ${literal}::vector
        LIMIT ${perList}
      ), f AS (
        SELECT c.id, c."documentId", d."fileName", c.content, c."pageStart", c."pageEnd", c."sectionTitle",
               c.metadata->>'title' AS title, c.metadata->'keywords' AS keywords,
               (1 - (c.embedding <=> ${literal}::vector))::float8 AS cos, c.embedding AS emb,
               ts_rank_cd(c."searchVec", websearch_to_tsquery('simple', rag_fts_text(${tsq})), 32)::float8 AS fts
        FROM "DocumentChunk" c JOIN "TenantDocument" d ON d.id = c."documentId"
        WHERE ${tsq} <> '' AND c."tenantId" = ${tenantId} AND d."tenantId" = ${tenantId} AND d.status = 'ready' AND d.audience = 'customer' AND c.embedding IS NOT NULL AND (d."embeddingModel" IS NULL OR d."embeddingModel" = ${EMBEDDING_MODEL})
          AND c."searchVec" @@ websearch_to_tsquery('simple', rag_fts_text(${tsq}))
        ORDER BY fts DESC, c.id
        LIMIT ${perList}
      ), cand AS (
        SELECT DISTINCT ON (id) id, emb FROM (SELECT id, emb FROM v UNION ALL SELECT id, emb FROM f) u ORDER BY id
      ), pairs AS (
        SELECT a.id AS a, b.id AS b FROM cand a JOIN cand b ON a.id < b.id WHERE 1 - (a.emb <=> b.emb) > ${NEAR_DUPLICATE_COSINE}
      )
      SELECT json_build_object(
        'v', (SELECT coalesce(json_agg(to_jsonb(x) - 'emb' ORDER BY x.cos DESC), '[]'::json) FROM v x),
        'f', (SELECT coalesce(json_agg(to_jsonb(x) - 'emb' ORDER BY x.fts DESC, x.id), '[]'::json) FROM f x),
        'p', (SELECT coalesce(json_agg(json_build_array(a, b)), '[]'::json) FROM pairs)
      ) AS r`;
  });
  const raw = rows[0]?.r ?? { v: [], f: [], p: [] };
  return fuseRaw(raw);
}
