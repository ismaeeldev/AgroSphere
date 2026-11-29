import { limit } from "@/lib/rate-limit/limit";
import { clientIp } from "@/lib/rate-limit/ip";

// Module 10.3 (SRS 4.6 / 5.6) - rate limits for Nearby Help. THREE independent fixed-window buckets, each with its
// own Redis key prefix so exhausting one can never affect another:
//   * map data endpoint  - ratelimit:nearby-map:{tenantId}:{ip}
//   * contact reveal     - ratelimit:nearby-reveal:{tenantId}:{customerId | anon:anonymousId}
//   * page render        - ratelimit:nearby-page:{tenantId}:{ip}
//   * reveal per IP      - ratelimit:nearby-revealip:{tenantId}:{ip}  (backstop: a guest who clears cookies gets a fresh
//                          anonymousId per request, which would otherwise make the per-identity reveal limit bypassable)
// A store outage degrades to a per-process counter (never fail-open on the reveal path: that is the scraping gap).
// Module 14.1: shared limiter; nearbyClientIp is now the shared lib/rate-limit/ip.ts clientIp.
export type NearbyBucket = "map" | "reveal" | "revealip" | "page";

const LIMITS: Record<NearbyBucket, { max: number; windowSeconds: number }> = {
  map: { max: 60, windowSeconds: 60 },
  reveal: { max: 10, windowSeconds: 10 * 60 },
  revealip: { max: 60, windowSeconds: 10 * 60 },
  page: { max: 120, windowSeconds: 60 },
};

export async function checkNearbyRateLimit(
  bucket: NearbyBucket,
  tenantId: string,
  identity: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { max, windowSeconds } = LIMITS[bucket];
  const r = await limit({
    prefix: `ratelimit:nearby-${bucket}`,
    key: `${tenantId}:${identity}`,
    limit: max,
    windowSec: windowSeconds,
    onError: "memory",
    logTag: `nearby-${bucket}`,
  });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}

export const RATE_LIMIT_MESSAGES = {
  reveal: "Too many requests — please try again in a moment",
  revealip: "Too many requests — please try again in a moment",
  map: "Too many requests loading field officers — please try again in a moment",
  page: "Too many requests — please try again in a moment",
} as const;

/** Client IP for the IP-keyed buckets: the shared helper (see lib/rate-limit/ip.ts for the trusted-proxy caveat). */
export function nearbyClientIp(h: { get(name: string): string | null }): string {
  return clientIp(h);
}
