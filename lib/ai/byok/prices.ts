// ONE versioned price table (R-19, R-20, R-38). Integer micro-USD per 1,000,000 tokens (USD 0.15/M = 150000).
// Every entry was verified against the provider's official pricing page on `verifiedOn`; an entry with verified:false (or a
// model not listed) is treated as UNMEASURED by the ledger. Update PRICE_TABLE_UPDATED whenever the table is re-verified.
export type PriceProvider = "openai" | "anthropic";
export interface Price {
  inMicroPerM: number;
  outMicroPerM: number;
  cachedInMicroPerM: number;
}
export interface PriceEntry extends Price {
  verified: boolean;
  source: string;
  verifiedOn: string;
}

export const PRICE_TABLE_UPDATED = "2026-11-20";
const OPENAI_SRC = "https://developers.openai.com/api/docs/pricing";
const ANTHROPIC_SRC = "https://platform.claude.com/docs/en/about-claude/pricing";

export const PRICE_TABLE: Record<string, PriceEntry> = {
  "openai:gpt-4o-mini": { inMicroPerM: 150_000, outMicroPerM: 600_000, cachedInMicroPerM: 75_000, verified: true, source: OPENAI_SRC, verifiedOn: PRICE_TABLE_UPDATED },
  "openai:gpt-4.1-mini": { inMicroPerM: 400_000, outMicroPerM: 1_600_000, cachedInMicroPerM: 100_000, verified: true, source: OPENAI_SRC, verifiedOn: PRICE_TABLE_UPDATED },
  "openai:gpt-4o": { inMicroPerM: 2_500_000, outMicroPerM: 10_000_000, cachedInMicroPerM: 1_250_000, verified: true, source: OPENAI_SRC, verifiedOn: PRICE_TABLE_UPDATED },
  "openai:text-embedding-3-small": { inMicroPerM: 20_000, outMicroPerM: 0, cachedInMicroPerM: 20_000, verified: true, source: OPENAI_SRC, verifiedOn: PRICE_TABLE_UPDATED },
  "anthropic:claude-haiku-4-5": { inMicroPerM: 1_000_000, outMicroPerM: 5_000_000, cachedInMicroPerM: 100_000, verified: true, source: ANTHROPIC_SRC, verifiedOn: PRICE_TABLE_UPDATED },
};

export function priceFor(provider: string, model: string): Price | null {
  const k = `${provider}:${model}`;
  if (!Object.hasOwn(PRICE_TABLE, k)) return null;
  const e = PRICE_TABLE[k];
  return e.verified ? { inMicroPerM: e.inMicroPerM, outMicroPerM: e.outMicroPerM, cachedInMicroPerM: e.cachedInMicroPerM } : null;
}

export function priceTableStale(now: Date, updated: string = PRICE_TABLE_UPDATED): boolean {
  return now.getTime() - Date.parse(`${updated}T00:00:00Z`) > 90 * 864e5;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

/** Integer micro-USD, rounded half up. Null when the usage is not finite (=> unmeasured). Negative counts clamp to 0. */
export function costMicro(price: Price, u: Usage): number | null {
  if (![u.inputTokens, u.outputTokens, u.cachedTokens].every(Number.isFinite)) return null;
  const inp = Math.max(0, Math.floor(u.inputTokens));
  const out = Math.max(0, Math.floor(u.outputTokens));
  const cached = Math.min(inp, Math.max(0, Math.floor(u.cachedTokens)));
  const num = BigInt(inp - cached) * BigInt(price.inMicroPerM) + BigInt(cached) * BigInt(price.cachedInMicroPerM) + BigInt(out) * BigInt(price.outMicroPerM);
  const v = (num + 500_000n) / 1_000_000n;
  return v > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(v);
}
