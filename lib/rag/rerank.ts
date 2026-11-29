import type { HybridCandidate } from "./hybrid";
import { RRF_K } from "./hybrid";
import { normNumber, numbersIn, queryTerms, tokenize } from "./terms";

// Module 11 rg1 - DETERMINISTIC reranker (default; no LLM, no network, microseconds).
//   score = 0.55 * rrfNorm + 0.25 * termOverlap + 0.12 * titleBoost + 0.08 * numberMatch
// then greedy selection with (1) near-duplicate removal (pairs with cosine > 0.95 computed in SQL), (2) a diversity penalty
// per chunk already picked from the same document, (3) a floor relative to the best score so weak tail chunks are not padded in.

export const RERANK_WEIGHTS = { rrf: 0.55, overlap: 0.25, title: 0.12, numbers: 0.08 } as const;
const MAX_RRF = 2 / (RRF_K + 1);
export const ANCHOR_MIN_COSINE = 0.4;

export interface RerankOptions {
  /** Final count (default 5, clamp 4..6). */
  limit?: number;
  /** Penalty subtracted per already-selected chunk of the same document (default 0.07). */
  diversityPenalty?: number;
  /** Drop chunks scoring below this fraction of the top score (default 0.45). */
  tailFloor?: number;
}

export interface ScoredCandidate extends HybridCandidate {
  score: number;
  overlap: number;
}

export function scoreCandidate(query: string, c: HybridCandidate): { score: number; overlap: number; title: number; numbers: number } {
  const terms = queryTerms(query);
  const body = new Set(tokenize(c.content));
  const head = new Set(tokenize(`${c.title ?? ""} ${c.sectionTitle ?? ""} ${c.keywords.join(" ")} ${c.fileName}`));
  const overlap = terms.length ? terms.filter((t) => body.has(t) || head.has(t)).length / terms.length : 0;
  const title = terms.length ? terms.filter((t) => head.has(t)).length / terms.length : 0;
  const qNums = numbersIn(query);
  const cNums = new Set(numbersIn(c.content).map(normNumber));
  const numbers = qNums.length ? qNums.filter((n) => cNums.has(normNumber(n))).length / qNums.length : 0;
  const rrfN = Math.min(1, c.rrf / MAX_RRF);
  const w = RERANK_WEIGHTS;
  return { score: w.rrf * rrfN + w.overlap * overlap + w.title * title + w.numbers * numbers, overlap, title, numbers };
}

export function rerankCandidates(query: string, candidates: HybridCandidate[], nearDuplicates: Array<[string, string]>, opts: RerankOptions = {}): ScoredCandidate[] {
  const limit = Math.max(4, Math.min(opts.limit ?? 5, 6));
  const penalty = opts.diversityPenalty ?? 0.07;
  const floor = opts.tailFloor ?? 0.45;
  const dup = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    let s = dup.get(a);
    if (!s) dup.set(a, (s = new Set()));
    s.add(b);
  };
  for (const [a, b] of nearDuplicates) {
    link(a, b);
    link(b, a);
  }
  const scored: ScoredCandidate[] = candidates
    .map((c) => {
      const s = scoreCandidate(query, c);
      return { ...c, score: s.score, overlap: s.overlap };
    })
    .sort((a, b) => b.score - a.score || b.cosine - a.cosine || a.id.localeCompare(b.id));
  const picked: ScoredCandidate[] = [];
  const perDoc = new Map<string, number>();
  const pool = [...scored];
  const best = scored[0]?.score ?? 0;
  while (picked.length < limit && pool.length) {
    let bi = -1;
    let bs = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (picked.some((p) => dup.get(p.id)?.has(c.id))) continue; // near-duplicate of a chunk already chosen
      const adj = c.score - penalty * (perDoc.get(c.documentId) ?? 0);
      if (adj > bs) {
        bs = adj;
        bi = i;
      }
    }
    if (bi < 0) break;
    const c = pool.splice(bi, 1)[0];
    if (picked.length >= 1 && c.score < best * floor) break;
    picked.push(c);
    perDoc.set(c.documentId, (perDoc.get(c.documentId) ?? 0) + 1);
  }
  // Semantic anchor: the single best embedding match (cosine >= ANCHOR_MIN_COSINE) is never pushed out by lexical double-hits
  // (e.g. "poisoned by a spray" must still return the first-aid chunk although "spray" matches many other chunks). Keeps rank order by score.
  const anchor = candidates.reduce<HybridCandidate | null>((b, c) => (!b || c.cosine > b.cosine ? c : b), null);
  if (anchor && anchor.cosine >= ANCHOR_MIN_COSINE && !picked.some((p) => p.id === anchor.id) && !picked.some((p) => dup.get(p.id)?.has(anchor.id))) {
    const a = scored.find((x) => x.id === anchor.id);
    if (a) {
      if (picked.length >= limit) picked.pop();
      picked.push(a);
      picked.sort((x, y) => y.score - x.score || y.cosine - x.cosine || x.id.localeCompare(y.id));
    }
  }
  return picked;
}
