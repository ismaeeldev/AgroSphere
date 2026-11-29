import { limit } from "@/lib/rate-limit/limit";
import type { RateLimitResult } from "@/lib/diagnosis/rate-limit";

// Module 12.5 - per-customer throttle for the wishlist / stock-watch mutations (20 per minute, the per-customer
// precedent 6.4 set). Key: ratelimit:{kind}:{customerId}. A store outage degrades to a per-process counter.
// Module 14.1: shared limiter (onError "memory").
export const CUSTOMER_WRITE_LIMIT = { max: 20, windowSeconds: 60 } as const;

export function customerRateLimitKey(kind: "wishlist" | "stock-watch", customerId: string): string {
  return `ratelimit:${kind}:${customerId}`;
}

export async function checkCustomerRateLimit(kind: "wishlist" | "stock-watch", customerId: string): Promise<RateLimitResult> {
  const { max, windowSeconds } = CUSTOMER_WRITE_LIMIT;
  const r = await limit({ prefix: `ratelimit:${kind}`, key: customerId, limit: max, windowSec: windowSeconds, onError: "memory", logTag: "customer-rate-limit" });
  return r.success ? { allowed: true, retryAfterSeconds: 0 } : { allowed: false, retryAfterSeconds: Math.max(1, r.retryAfterSeconds || windowSeconds) };
}
