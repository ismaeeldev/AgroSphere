import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";

// Module 14.1 (SRS 5.6 row 9) - per-staff-account throttle on the refund action:
// ratelimit:refund:{tenantId}:{staffUserId}, 10 per 15 min. Money-moving but staff-authenticated, so a store
// outage degrades to a per-process counter (neither open nor a hard outage for legitimate refunds).
export const REFUND_LIMIT = { limit: 10, windowSec: 15 * 60 } as const;

export async function checkRefundRateLimit(tenantId: string, staffUserId: string, store?: CounterStore) {
  const r = await limit({ prefix: "ratelimit:refund", key: `${tenantId}:${staffUserId}`, ...REFUND_LIMIT, onError: "memory", store, logTag: "refund" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}
