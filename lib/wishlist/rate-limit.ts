import { Redis } from "@upstash/redis";
import { memoryHit, type RateLimitResult } from "@/lib/diagnosis/rate-limit";

// Module 12.5 - per-customer throttle for the wishlist / stock-watch mutations (20 per minute, the
// per-customer precedent 6.4 set for review submissions). Key: ratelimit:{kind}:{customerId}.
// A Redis outage degrades to a per-process counter (never fail-open).
export const CUSTOMER_WRITE_LIMIT = { max: 20, windowSeconds: 60 } as const;

export function customerRateLimitKey(kind: "wishlist" | "stock-watch", customerId: string): string {
  return `ratelimit:${kind}:${customerId}`;
}

let redis: Redis | null = null;
export async function checkCustomerRateLimit(kind: "wishlist" | "stock-watch", customerId: string): Promise<RateLimitResult> {
  const key = customerRateLimitKey(kind, customerId);
  const { max, windowSeconds } = CUSTOMER_WRITE_LIMIT;
  try {
    redis ??= new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, windowSeconds);
    return n <= max ? { allowed: true, retryAfterSeconds: 0 } : { allowed: false, retryAfterSeconds: windowSeconds };
  } catch {
    return memoryHit(key, max, windowSeconds);
  }
}
