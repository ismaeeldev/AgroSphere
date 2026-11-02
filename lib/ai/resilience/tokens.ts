export interface EstimateTokensOptions {
  /** Fractional safety margin added on top of chars/4. Default 0.1 (10%). */
  safetyMargin?: number;
}

/**
 * Conservative token estimate: ceil(chars / 4 * (1 + margin)). English averages ~4 chars/token; text with
 * many non-Latin characters can be worse, so raise the margin for those inputs.
 */
export function estimateTokens(text: string, opts: EstimateTokensOptions = {}): number {
  if (!text) return 0;
  const margin = Math.max(0, opts.safetyMargin ?? 0.1);
  return Math.ceil((text.length * (1 + margin)) / 4 - 1e-9); // epsilon avoids float drift (100*1.1)
}
