import type { CounterStore } from "@/lib/rate-limit/store";
import { limit, memoryHit as sharedMemoryHit, resetMemory } from "@/lib/rate-limit/limit";
import { DIAGNOSIS_IP_RATE_LIMITS, DIAGNOSIS_RATE_LIMIT } from "./config";

// Module 11.3 (SRS 5.6 / 5.6a) - per-session diagnosis throttle. Redis key `ratelimit:ai-diagnose:{userId|anonymousId}`
// (two-branch rule). Fixed window; a store outage degrades to a per-process counter - never fail-open (the cost
// backstop is the separate tenant daily cap). Module 14.1: shared limiter.

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}
export type DiagnosisRateLimiter = (identity: string) => Promise<RateLimitResult>;

export function diagnosisRateLimitKey(identity: string): string {
  return `ratelimit:ai-diagnose:${identity}`;
}

export const memoryHit = sharedMemoryHit;

export function resetDiagnosisRateLimitMemory(): void {
  resetMemory();
}

export const checkDiagnosisRateLimit: DiagnosisRateLimiter = async (identity) => {
  const { max, windowSeconds } = DIAGNOSIS_RATE_LIMIT;
  const r = await limit({ prefix: "ratelimit:ai-diagnose", key: identity, limit: max, windowSec: windowSeconds, onError: "memory", logTag: "diagnose" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
};

// Per-IP layer (hour + day windows). Keys ratelimit:ai-diagnose-ip:hour|day : {tenantId}:{ip}. An unknown IP (no proxy
// header, e.g. local dev) is not limited here: a shared "unknown" bucket would block every such visitor at once; the
// per-session limit, the monthly cap and the tenant daily cost cap still apply.
export type DiagnosisIpRateLimiter = (tenantId: string, ip: string | null | undefined, store?: CounterStore) => Promise<RateLimitResult>;

export const checkDiagnosisIpRateLimit: DiagnosisIpRateLimiter = async (tenantId, ip, store) => {
  if (!ip || ip === "unknown") return { allowed: true, retryAfterSeconds: 0 };
  let worst = 0;
  for (const [w, prefix] of [["hour", "ratelimit:ai-diagnose-ip:hour"], ["day", "ratelimit:ai-diagnose-ip:day"]] as const) {
    const { max, windowSeconds } = DIAGNOSIS_IP_RATE_LIMITS[w];
    const r = await limit({ prefix, key: `${tenantId}:${ip}`, limit: max, windowSec: windowSeconds, onError: "memory", logTag: "diagnose-ip", store });
    if (!r.success) worst = Math.max(worst, r.retryAfterSeconds);
  }
  return worst > 0 ? { allowed: false, retryAfterSeconds: worst } : { allowed: true, retryAfterSeconds: 0 };
};
