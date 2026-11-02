import { Redis } from "@upstash/redis";

// Module 10.3 (SRS 4.6 / 5.6) - rate limits for Nearby Help. THREE independent fixed-window buckets,
// each with its own Redis key prefix so exhausting one can never affect another:
//   * map data endpoint  - ratelimit:nearby-map:{tenantId}:{ip}
//   * contact reveal     - ratelimit:nearby-reveal:{tenantId}:{customerId | anon:anonymousId}
//   * page render        - ratelimit:nearby-page:{tenantId}:{ip}
// Same Upstash incr+expire pattern as lib/back-in-stock-rate-limit.ts. A Redis outage degrades to a
// per-process in-memory counter (never fail-open on the contact-reveal path: that is the scraping gap).
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

export type NearbyBucket = "map" | "reveal" | "page";

const LIMITS: Record<NearbyBucket, { max: number; windowSeconds: number }> = {
  map: { max: 60, windowSeconds: 60 },
  reveal: { max: 10, windowSeconds: 10 * 60 },
  page: { max: 120, windowSeconds: 60 },
};

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryHit(key: string, max: number, windowSeconds: number) {
  const now = Date.now();
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowSeconds * 1000 };
    memory.set(key, entry);
  }
  entry.count += 1;
  return { allowed: entry.count <= max, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

export async function checkNearbyRateLimit(
  bucket: NearbyBucket,
  tenantId: string,
  identity: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { max, windowSeconds } = LIMITS[bucket];
  const key = `ratelimit:nearby-${bucket}:${tenantId}:${identity}`;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
    if (count <= max) return { allowed: true, retryAfterSeconds: 0 };
    const ttl = await redis.ttl(key);
    return { allowed: false, retryAfterSeconds: ttl > 0 ? ttl : windowSeconds };
  } catch (err) {
    console.error(`[nearby-help] ${bucket} rate-limit check failed; using in-memory counter`, err);
    return memoryHit(key, max, windowSeconds);
  }
}

export const RATE_LIMIT_MESSAGES = {
  reveal: "Too many requests — please try again in a moment",
  map: "Too many requests loading field officers — please try again in a moment",
  page: "Too many requests — please try again in a moment",
} as const;

/**
 * Client IP for the IP-keyed buckets. Prefers the platform-set headers (Vercel overwrites these, so a client
 * cannot spoof them) and only then the LEFTMOST x-forwarded-for entry. Behind any other proxy, configure it to
 * overwrite x-forwarded-for / x-real-ip, otherwise a client could rotate the header to dodge the bucket.
 */
export function nearbyClientIp(h: { get(name: string): string | null }): string {
  const first = (v: string | null) => v?.split(",")[0]?.trim() || "";
  return first(h.get("x-vercel-forwarded-for")) || first(h.get("x-real-ip")) || first(h.get("x-forwarded-for")) || "unknown";
}
