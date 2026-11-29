// Test-and-save validation of a SUBMITTED key (R-9): one minimal real provider call per provider against the FIXED official endpoint
// (R-5: no baseURL option exists anywhere). Reasons returned to the owner are fixed strings: provider error text is never forwarded
// because providers echo a masked copy of the key in their 401 messages.
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { EMBEDDING_MODEL } from "@/lib/ai/chat/constants";
import { ANTHROPIC_FALLBACK_MODELS, DEFAULT_CHAT_MODEL, isAllowedChatModel } from "./models";
import type { AiProvider } from "@/lib/ai/keys";

export type ValidationReason = "invalid_key" | "no_credit" | "model_unavailable" | "rate_limited" | "unreachable" | "malformed";
export type ValidationResult = { ok: true } | { ok: false; reason: ValidationReason; message: string };

export const VALIDATION_MESSAGES: Record<ValidationReason, string> = {
  invalid_key: "The provider rejected this key. Check that you copied the whole key and that it has not been deleted.",
  no_credit: "The provider says this account has no credit. Add credit with the provider, then try again.",
  model_unavailable: "This key cannot use the selected model. Pick another model or check the key's permissions.",
  rate_limited: "The provider is rate limiting this key right now. Wait a minute and try again.",
  unreachable: "We could not reach the provider. Try again in a moment.",
  malformed: "That does not look like a valid key for this provider.",
};

export function looksLikeKey(provider: AiProvider, key: string): boolean {
  if (typeof key !== "string" || key.length < 20 || key.length > 300 || /[\s\u0000-\u001f\u007f]/.test(key)) return false;
  if (provider === "openai") return key.startsWith("sk-");
  if (provider === "anthropic") return key.startsWith("sk-ant-");
  return /^[A-Za-z0-9_-]+$/.test(key);
}

type SdkError = { status?: number; code?: string; error?: { code?: string; type?: string } };
/** Maps a provider SDK failure onto a fixed reason. Exported for tests (fault injection: 401/429/insufficient_quota/404/500/timeouts). */
export function classifyValidationError(err: unknown): ValidationReason {
  const e = (err ?? {}) as SdkError;
  const code = e.code ?? e.error?.code ?? e.error?.type ?? "";
  if (e.status === 401 || e.status === 403) return "invalid_key";
  if (code === "insufficient_quota" || /billing|credit/i.test(String(code))) return "no_credit";
  if (e.status === 402) return "no_credit";
  if (e.status === 404 || code === "model_not_found") return "model_unavailable";
  if (e.status === 429) return "rate_limited";
  return "unreachable";
}

export async function validateProviderKey(provider: AiProvider, key: string, model: string | null, fetchImpl: typeof fetch = fetch): Promise<ValidationResult> {
  if (!looksLikeKey(provider, key)) return { ok: false, reason: "malformed", message: VALIDATION_MESSAGES.malformed };
  try {
    if (provider === "openai") {
      const chosen = model && isAllowedChatModel(model) ? model : DEFAULT_CHAT_MODEL;
      const c = new OpenAI({ apiKey: key, timeout: 15_000, maxRetries: 0 });
      await c.chat.completions.create({ model: chosen, max_tokens: 1, messages: [{ role: "user", content: "ok" }] });
      // Embeddings are OpenAI only and the model is fixed: the key must be able to use it (R-12).
      await c.embeddings.create({ model: EMBEDDING_MODEL, input: "ok" });
    } else if (provider === "anthropic") {
      const c = new Anthropic({ apiKey: key, timeout: 15_000, maxRetries: 0 });
      await c.messages.create({ model: ANTHROPIC_FALLBACK_MODELS[0].id, max_tokens: 1, messages: [{ role: "user", content: "ok" }] });
    } else {
      // Kindwise: the free usage endpoint (no credit is spent). Fixed host.
      const res = await fetchImpl("https://crop.kindwise.com/api/v1/usage_info", { headers: { "Api-Key": key }, signal: AbortSignal.timeout(15_000) });
      if (res.status === 401 || res.status === 403) return { ok: false, reason: "invalid_key", message: VALIDATION_MESSAGES.invalid_key };
      if (!res.ok) return { ok: false, reason: "unreachable", message: VALIDATION_MESSAGES.unreachable };
    }
    return { ok: true };
  } catch (err) {
    const reason = classifyValidationError(err);
    return { ok: false, reason, message: VALIDATION_MESSAGES[reason] };
  }
}
