import OpenAI from "openai";
import { AI_POLICIES, ValidationAiError, batchByTokenBudget, callWithPolicy, mapLimit, splitBatchOnTooLarge, type AiPolicy, type RetryOptions } from "@/lib/ai/resilience";
import { EMBEDDING_COST_PER_1K_TOKENS, EMBEDDING_DIMS, EMBEDDING_MODEL, EMBED_BATCH_SIZE, EMBED_BATCH_TOKENS } from "./constants";
import { estimateTokens } from "./chunking";
import { withTrialEmbeddingBudget } from "@/lib/ai/byok/trial-embedding";
import { aiCtx, getProviderKey, recordCall, runWithAiContext } from "@/lib/ai/byok/context";

export interface Embedder {
  /** Returns one vector per input, in order. May issue several API calls; throws AiError on failure. */
  embed(inputs: string[], opts?: { tenantId?: string }): Promise<number[][]>;
}

// Own breaker key so an embeddings outage never trips chat (and vice versa).
const EMBED_POLICY: AiPolicy = { ...AI_POLICIES.openaiEmbeddings, vendor: "openai-embeddings" as unknown as AiPolicy["vendor"] };

export function validateVectors(vectors: number[][], expected: number): void {
  if (vectors.length !== expected || vectors.some((v) => !Array.isArray(v) || v.length !== EMBEDDING_DIMS || v.some((n) => !Number.isFinite(n)))) {
    throw new ValidationAiError("Embedding response had an unexpected shape.", { code: "ai_validation", vendor: "openai" });
  }
}

type CallFn = (inputs: string[], signal: AbortSignal) => Promise<number[][]>;

/** Embedder over an injectable single-call function (tests inject fakes; production uses OpenAI). */
export function makeEmbedder(call: CallFn, policy: AiPolicy = EMBED_POLICY, extra: Partial<RetryOptions> = {}): Embedder {
  return {
    // A tenantId (document pipeline / jobs) binds the provider calls to that tenant's key and ledger (R-1, R-18).
    embed(inputs, opts) {
      return opts?.tenantId ? runWithAiContext({ tenantId: opts.tenantId }, () => run(inputs)) : run(inputs);
    },
  };
  async function run(inputs: string[]): Promise<number[][]> {
    {
      if (!inputs.length) return [];
      const batches = batchByTokenBudget(inputs, (s) => estimateTokens(s), EMBED_BATCH_TOKENS, EMBED_BATCH_SIZE);
      const results = await mapLimit(batches, 3, (batch) =>
        splitBatchOnTooLarge(batch, async (b) => {
          const vectors = await callWithPolicy(policy, (signal) => call([...b], signal), extra);
          validateVectors(vectors, b.length);
          return vectors;
        }),
      );
      return results.flat();
    }
  }
}

export const openAiEmbedder: Embedder = makeEmbedder(async (inputs, signal) => {
  const k = await getProviderKey("openai"); // the resolver is the only key source (R-2)
  const client = new OpenAI({ apiKey: k.key, maxRetries: 0 }); // retries live in callWithPolicy
  const res = await withTrialEmbeddingBudget(aiCtx()?.tenantId ?? null, k.source, inputs.reduce((n, x) => n + estimateTokens(x), 0), () => client.embeddings.create({ model: EMBEDDING_MODEL, input: inputs }, { signal }));
  recordCall({ provider: "openai", model: EMBEDDING_MODEL, feature: "embedding", source: k.source, usage: res.usage ? { inputTokens: res.usage.prompt_tokens, outputTokens: 0, cachedTokens: 0 } : null });
  return res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
});

export function estimateEmbeddingCost(inputs: string[]): number {
  return (inputs.reduce((n, s) => n + estimateTokens(s), 0) / 1000) * EMBEDDING_COST_PER_1K_TOKENS;
}

/** pgvector text literal, e.g. "[0.1,0.2]". Rejects non-finite numbers. */
export function toVectorLiteral(v: number[]): string {
  if (v.some((n) => !Number.isFinite(n))) throw new Error("Non-finite embedding value.");
  return `[${v.join(",")}]`;
}
