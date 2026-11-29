export interface EstimateTokensOptions {
  /** Fractional safety margin added on top of chars/4. Default 0.1 (10%). */
  safetyMargin?: number;
}

/**
 * Conservative token estimate: ceil((latin / 4 + other) * (1 + margin)). English averages ~4 chars/token, but
 * non-Latin scripts (Urdu, Arabic, Devanagari, CJK, ...) tokenise at roughly 1-2 characters per token, so each
 * such character is counted as a whole token (F-2725: chars/4 undercounted Urdu and Arabic prompts, so the
 * reserved cost and the daily cap were too low). Latin-1 and Latin Extended characters keep the chars/4 rule.
 */
export function estimateTokens(text: string, opts: EstimateTokensOptions = {}): number {
  if (!text) return 0;
  const margin = Math.max(0, opts.safetyMargin ?? 0.1);
  const other = (text.match(/[ɐ-￿]/g) ?? []).length;
  const latin = text.length - other;
  return Math.ceil(((latin / 4 + other) * (1 + margin)) - 1e-9); // epsilon avoids float drift (100*1.1)
}
