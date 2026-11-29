import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";

// Module 14.1 (SRS 5.6 row 8) - per-customer-per-product review submission limit. Module 6.4/10.x built the review
// MODERATION surface only; no storefront review-submission endpoint exists yet, so this ready-made helper is what that
// endpoint must call (authenticated customer -> userId branch of the two-branch key; no guest branch needed).
// ratelimit:review:{tenantId}:{customerId}:{productId}, 5 per hour; a store outage degrades to a per-process counter.
export const REVIEW_LIMIT = { limit: 5, windowSec: 3600 } as const;

export async function checkReviewRateLimit(tenantId: string, customerId: string, productId: string, store?: CounterStore) {
  const r = await limit({ prefix: "ratelimit:review", key: `${tenantId}:${customerId}:${productId}`, ...REVIEW_LIMIT, onError: "memory", store, logTag: "review" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}
