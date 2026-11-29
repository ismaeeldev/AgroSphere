import { classifyContent } from "@/lib/moderation/classify-content";
import { checkAndReserveAiCostBudget, releaseAiCostBudget } from "@/lib/ai/cost-budget";
import { signedDeliveryUrl } from "@/lib/cloudinary/signed-delivery";
import { AI_POLICIES, withRetry, withTimeout, retryOptionsFor, NonRetryableAiError } from "@/lib/ai/resilience";
import { openAiEmbedder } from "./embeddings";
import { defaultExtractor } from "./extract";
import { MAX_DOCUMENT_BYTES, PLAN_LIMITS } from "./constants";
import type { PipelineDeps } from "./pipeline";

const MAX_STORED_BYTES = PLAN_LIMITS.business.maxBytes + MAX_DOCUMENT_BYTES; // defensive ceiling on what we download

export const realPipelineDeps: PipelineDeps = {
  // The signed URL is minted fresh per attempt (it expires); transient HTTP failures retry with backoff,
  // and the error carries `status` so the shared classifier treats 4xx as final and 5xx/429 as retryable.
  async fetchFile(storedUrl) {
    const policy = AI_POLICIES.cloudinaryUpload;
    return withRetry(
      (attempt) =>
        withTimeout(async (signal) => {
          void attempt;
          const res = await fetch(signedDeliveryUrl(storedUrl, { expiresInSeconds: 300 }), { signal });
          if (!res.ok) {
            throw Object.assign(new Error(`Could not download the stored file (HTTP ${res.status}).`), {
              status: res.status,
              headers: { "retry-after": res.headers.get("retry-after") ?? undefined },
            });
          }
          const declared = Number(res.headers.get("content-length") ?? 0);
          if (declared > MAX_STORED_BYTES) throw new NonRetryableAiError("Stored file is larger than the allowed maximum.", { code: "ai_content_too_large" });
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > MAX_STORED_BYTES) throw new NonRetryableAiError("Stored file is larger than the allowed maximum.", { code: "ai_content_too_large" });
          return buf;
        }, policy.timeoutMs, { vendor: "cloudinary" }),
      retryOptionsFor(policy),
    );
  },
  extractor: defaultExtractor,
  embedder: openAiEmbedder,
  classify: (text, context, tenantId) => classifyContent(text, context, { tenantId }),
  reserveBudget: (tenantId, cost) => checkAndReserveAiCostBudget(tenantId, "openai", cost),
  releaseBudget: (tenantId, cost) => releaseAiCostBudget(tenantId, "openai", cost),
};
