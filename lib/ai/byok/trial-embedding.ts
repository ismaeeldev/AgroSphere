// Trial lifetime embedding budget (R-25, T-25): tokens a trial tenant may spend on document embeddings with the PLATFORM key.
// Taken with ONE atomic SQL statement (cannot overshoot under concurrency), corrected to the provider-reported tokens afterwards,
// and given back when the call fails. Beyond the budget, uploads need the company's own key.
import { BudgetExhaustedAiError } from "@/lib/ai/resilience";
import { byokEnforced } from "@/lib/ai/keys";
import { getTrialSettings } from "./trial-settings";

export const TRIAL_EMBEDDING_MESSAGE = "Free trial document-reading budget used up. Connect your own OpenAI key in AI settings to keep adding documents.";

export async function reserveTrialEmbeddingTokens(tenantId: string, tokens: number): Promise<boolean> {
  const t = await getTrialSettings();
  if (t.killSwitch) return false;
  const n = Math.max(0, Math.ceil(tokens));
  const { withTenantContext } = await import("@/lib/auth-db");
  const res = await withTenantContext(tenantId, (tx) =>
    tx.$executeRaw`INSERT INTO "TenantAiTrialUsage" ("tenantId","embeddingTokensUsed","updatedAt") SELECT ${tenantId}, ${n}::bigint, now() WHERE ${n}::bigint <= ${t.embeddingBudget}::bigint
      ON CONFLICT ("tenantId") DO UPDATE SET "embeddingTokensUsed" = "TenantAiTrialUsage"."embeddingTokensUsed" + ${n}::bigint, "updatedAt" = now()
      WHERE "TenantAiTrialUsage"."embeddingTokensUsed" + ${n}::bigint <= ${t.embeddingBudget}::bigint`,
  );
  return res === 1;
}

/** delta may be negative (give back / correct to the real usage); never takes the counter below zero. */
export async function adjustTrialEmbeddingTokens(tenantId: string, delta: number): Promise<void> {
  if (!Number.isFinite(delta) || delta === 0) return;
  const { withTenantContext } = await import("@/lib/auth-db");
  await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "TenantAiTrialUsage" SET "embeddingTokensUsed" = GREATEST(0, "embeddingTokensUsed" + ${Math.round(delta)}::bigint), "updatedAt" = now() WHERE "tenantId" = ${tenantId}`);
}

/** Wraps one embeddings call for a TRIAL key source; any other source (or the flag off) runs `call` untouched. */
export async function withTrialEmbeddingBudget<R extends { usage?: { prompt_tokens?: number } | null }>(tenantId: string | null, source: string, estimatedTokens: number, call: () => Promise<R>): Promise<R> {
  if (!tenantId || source !== "trial" || !byokEnforced()) return call();
  if (!(await reserveTrialEmbeddingTokens(tenantId, estimatedTokens))) throw new BudgetExhaustedAiError(TRIAL_EMBEDDING_MESSAGE, { vendor: "openai", userMessage: TRIAL_EMBEDDING_MESSAGE });
  try {
    const r = await call();
    const real = r.usage?.prompt_tokens;
    if (typeof real === "number") await adjustTrialEmbeddingTokens(tenantId, real - Math.ceil(estimatedTokens)).catch(() => undefined);
    return r;
  } catch (e) {
    await adjustTrialEmbeddingTokens(tenantId, -Math.ceil(estimatedTokens)).catch(() => undefined);
    throw e;
  }
}
