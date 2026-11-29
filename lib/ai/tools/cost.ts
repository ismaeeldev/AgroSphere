// Cost model of the tool-using assistant. Prices are USD per 1M tokens for the default models
// (gpt-4o-mini; claude-haiku-4-5). They only need to be conservative: the number settles the reservation made through
// lib/ai/cost-budget.ts and feeds the dashboard's "this month" indicator.

export const PRICE_PER_MTOK = {
  openai: { input: 0.15, output: 0.6 },
  anthropic: { input: 1.0, output: 5.0 },
} as const;

/** Reserved up front against the tenant's daily cap for ONE agent turn (<= 4 model calls + a document embedding). */
export const AGENT_RESERVE_USD = 0.012;
/** Upper bound for one more model call, used to decide whether the loop may continue within its reservation. */
export const AGENT_MAX_CALL_OUTPUT_TOKENS = 500;

export function costOfUsage(provider: "openai" | "anthropic", usage: { inputTokens: number; outputTokens: number }): number {
  const p = PRICE_PER_MTOK[provider];
  const c = (Math.max(0, usage.inputTokens) * p.input + Math.max(0, usage.outputTokens) * p.output) / 1_000_000;
  return Number.isFinite(c) ? c : 0;
}

/** Worst-case cost of the NEXT call given the prompt size (chars/3 is a deliberately pessimistic token estimate). */
export function estimateNextCall(provider: "openai" | "anthropic", promptChars: number): number {
  return costOfUsage(provider, { inputTokens: Math.ceil(promptChars / 3), outputTokens: AGENT_MAX_CALL_OUTPUT_TOKENS });
}

export function toMicro(usd: number): number {
  return Math.max(0, Math.round(usd * 1_000_000));
}
