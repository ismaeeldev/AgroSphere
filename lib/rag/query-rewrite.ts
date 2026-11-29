import { detectKeywords } from "./metadata";
import { queryTerms, tokenize } from "./terms";

// Module 11 rg1 - QUERY REWRITING. Turns a follow-up ("and for tomatoes?") into a standalone retrieval query using the last
// 2 to 4 turns. Two stages so the common case costs nothing:
//   1. needsRewrite(): deterministic heuristic (pronoun / ellipsis / missing-subject detection). No flag -> original query, no LLM.
//   2. rewriteQuery(): LLM rewrite with the CHEAP model ONLY when flagged, hard 3 s timeout, budget reserved first, and ANY failure
//      (timeout, vendor error, budget, empty/odd output) falls back to the ORIGINAL query.
// The rewritten text is used ONLY as the retrieval query (embedding + full-text). The model/prompt still receives the farmer's
// original message, so a rewrite can never smuggle instructions into the answer prompt.

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

export const REWRITE_TIMEOUT_MS = 3000;
export const REWRITE_COST_USD = 0.0003; // gpt-4o-mini, ~400 in / 40 out tokens, rounded up; reserved against the tenant cap
export const REWRITE_MAX_TURNS = 4;

const ELLIPSIS_START = /^\s*(and|also|or|but|what about|how about|what if|same for|aur|ya|aur\s+phir|phir)\b/i;
const PRONOUNS = /\b(it|its|this|that|these|those|they|them|their|he|she|the same|same one|one|wahi|iska|iski|uska|uski|unka|isse|usse|is ka|us ka)\b/i;

export interface RewriteDecision {
  rewrite: boolean;
  reason: "no_history" | "ellipsis" | "pronoun" | "short_no_subject" | "standalone";
}

/** Pure heuristic. Only ever true when there is a prior USER turn to borrow context from. */
export function needsRewrite(query: string, history: Turn[]): RewriteDecision {
  const prior = history.filter((t) => t.role === "user");
  if (!prior.length) return { rewrite: false, reason: "no_history" };
  const q = query.trim();
  if (ELLIPSIS_START.test(q)) return { rewrite: true, reason: "ellipsis" };
  if (PRONOUNS.test(q)) return { rewrite: true, reason: "pronoun" };
  const terms = queryTerms(q);
  const hasSubject = detectKeywords(q).length > 0;
  if (!hasSubject && terms.length <= 4 && tokenize(q).length <= 7) {
    const prevHadSubject = history.some((t) => detectKeywords(t.content).length > 0);
    if (prevHadSubject) return { rewrite: true, reason: "short_no_subject" };
  }
  return { rewrite: false, reason: "standalone" };
}

export function lastTurns(history: Turn[], n = REWRITE_MAX_TURNS): Turn[] {
  return history.slice(-Math.max(2, Math.min(n, 4)));
}

/** The only LLM seam. Real implementation: lib/rag/query-rewrite-llm.ts. Must honour `signal`. */
export type RewriteLlm = (input: { query: string; turns: Turn[] }, signal: AbortSignal) => Promise<string>;

export interface RewriteDeps {
  llm: RewriteLlm;
  /** Reserve the (tiny) cost against the tenant's daily cap BEFORE calling; false = skip the rewrite. */
  reserve?: (costUsd: number) => Promise<boolean>;
  timeoutMs?: number;
}

export interface RewriteResult {
  query: string; // what to retrieve with (original when anything went wrong)
  rewritten: boolean;
  reason: RewriteDecision["reason"] | "llm_failed" | "llm_timeout" | "budget" | "bad_output";
  costUsd: number;
  ms: number;
}

/** Output sanity: one short line, no markup/role prefixes. Anything else is rejected (-> original query). */
export function cleanRewrite(raw: string, original: string): string | null {
  const t = raw.replace(/^["'`\s]+|["'`\s]+$/g, "").replace(/^(standalone question|rewritten|query)\s*:\s*/i, "").trim();
  if (!t || t.includes("\n") || t.length > 300 || t.length < 3) return null;
  if (/^(sorry|i cannot|i can't|as an ai)/i.test(t)) return null;
  if (t.toLowerCase() === original.trim().toLowerCase()) return null;
  return t;
}

export async function rewriteQuery(query: string, history: Turn[], deps: RewriteDeps): Promise<RewriteResult> {
  const t0 = Date.now();
  const d = needsRewrite(query, history);
  const base = { query, rewritten: false, costUsd: 0, ms: 0 };
  if (!d.rewrite) return { ...base, reason: d.reason, ms: Date.now() - t0 };
  try {
    if (deps.reserve && !(await deps.reserve(REWRITE_COST_USD))) return { ...base, reason: "budget", ms: Date.now() - t0 };
  } catch {
    return { ...base, reason: "budget", ms: Date.now() - t0 };
  }
  const ctl = new AbortController();
  const timeoutMs = deps.timeoutMs ?? REWRITE_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const text = await Promise.race([
      deps.llm({ query, turns: lastTurns(history) }, ctl.signal),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => {
          ctl.abort();
          rej(new Error("rewrite_timeout"));
        }, timeoutMs);
      }),
    ]);
    const cleaned = cleanRewrite(text, query);
    if (!cleaned) return { ...base, reason: "bad_output", costUsd: REWRITE_COST_USD, ms: Date.now() - t0 };
    return { query: cleaned, rewritten: true, reason: d.reason, costUsd: REWRITE_COST_USD, ms: Date.now() - t0 };
  } catch (err) {
    const timedOut = (err as Error)?.message === "rewrite_timeout";
    return { ...base, reason: timedOut ? "llm_timeout" : "llm_failed", costUsd: REWRITE_COST_USD, ms: Date.now() - t0 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
