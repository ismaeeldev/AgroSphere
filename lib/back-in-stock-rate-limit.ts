import { Redis } from "@upstash/redis";

// Module 7.3 — per-IP limit on the public, unauthenticated back-in-stock opt-in (it writes a real
// BackInStockRequest row, so it must not be an unbounded anonymous write path). Same Upstash
// fixed-window pattern as lib/contact-rate-limit.ts, with its own `ratelimit:back-in-stock:*` key
// prefix so it stays collision-free against every other Redis consumer on the instance.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const WINDOW_SECONDS = 60 * 15;
const MAX_REQUESTS = 10;

/**
 * Returns false when this IP has exceeded the window. A Redis outage FAILS OPEN (logged): this is a
 * low-stakes opt-in capture with DB-level dedupe, and a cache outage must not break the storefront.
 */
export async function checkBackInStockRateLimit(tenantId: string, ip: string): Promise<boolean> {
  const key = `ratelimit:back-in-stock:${tenantId}:${ip}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, WINDOW_SECONDS);
    return count <= MAX_REQUESTS;
  } catch (err) {
    console.error("[back-in-stock] rate-limit check failed; allowing request", err);
    return true;
  }
}
