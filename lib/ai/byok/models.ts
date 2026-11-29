// Curated allowed chat models (R-15). One config file. Every id below is priced (and verified) in prices.ts; ids were checked
// against the providers' official pricing pages on PRICE_TABLE_UPDATED. The default and trial/demo model is the cheapest entry.
import type { PriceProvider } from "./prices";

export interface ModelOption {
  id: string;
  provider: PriceProvider;
  label: string;
  tier: "fast and low cost" | "balanced" | "highest quality";
  description: string;
}

export const CHAT_MODELS: ModelOption[] = [
  { id: "gpt-4o-mini", provider: "openai", label: "GPT-4o mini", tier: "fast and low cost", description: "Fast and the lowest cost. A good default for most questions." },
  { id: "gpt-4.1-mini", provider: "openai", label: "GPT-4.1 mini", tier: "balanced", description: "A step up in quality for longer or trickier questions, at a moderate cost." },
  { id: "gpt-4o", provider: "openai", label: "GPT-4o", tier: "highest quality", description: "Best answers of this list, slower and the highest cost." },
];
export const ANTHROPIC_FALLBACK_MODELS: ModelOption[] = [
  { id: "claude-haiku-4-5", provider: "anthropic", label: "Claude Haiku 4.5", tier: "fast and low cost", description: "Fast, used only as the optional backup when OpenAI is unavailable." },
];
/** Cheapest allowed model: the trial and demo model. */
export const DEFAULT_CHAT_MODEL = "gpt-4o-mini";
/** The embedding model is fixed (not selectable): vectors are 1536-dim and every document stores which model built it. */
export const FIXED_EMBEDDING_MODEL = "text-embedding-3-small";

export const isAllowedChatModel = (id: unknown): id is string => typeof id === "string" && CHAT_MODELS.some((m) => m.id === id);
