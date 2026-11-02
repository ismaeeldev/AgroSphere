import { Redis } from "@upstash/redis";
import { DIAGNOSIS_RATE_LIMIT } from "./config";

// Module 11.3 (SRS 5.6 / 5.6a) - per-session diagnosis throttle. Redis key `ratelimit:ai-diagnose:{userId|anonymousId}`
// (Module 11.4's key-namespace convention). Fixed window via incr+expire; a Redis outage degrades to a per-process
// in-memory counter - never fail-open (the cost backstop is the separate tenant daily cap).

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}
export type DiagnosisRateLimiter = (identity: string) => Promise<RateLimitResult>;

export function diagnosisRateLimitKey(identity: string): string {
  return `ratelimit:ai-diagnose:${identity}`;
}

const memory = new Map<string, { count: number; resetAt: number }>();

export function memoryHit(key: string, max: number, windowSeconds: number, now = Date.now()): RateLimitResult {
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowSeconds * 1000 };
    memory.set(key, entry);
  }
  entry.count += 1;
  const allowed = entry.count <= max;
  return { allowed, retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

export function resetDiagnosisRateLimitMemory(): void {
  memory.clear();
}

let redis: Redis | null = null;
function getRedis(): Redis {
  redis ??= new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
  return redis;
}

export const checkDiagnosisRateLimit: DiagnosisRateLimiter = async (identity) => {
  const { max, windowSeconds } = DIAGNOSIS_RATE_LIMIT;
  const key = diagnosisRateLimitKey(identity);
  try {
    const r = getRedis();
    const count = await r.incr(key);
    if (count === 1) await r.expire(key, windowSeconds);
    if (count <= max) return { allowed: true, retryAfterSeconds: 0 };
    const ttl = await r.ttl(key);
    return { allowed: false, retryAfterSeconds: ttl > 0 ? ttl : windowSeconds };
  } catch (err) {
    console.error("[diagnose] rate-limit check failed; using in-memory counter", err);
    return memoryHit(key, max, windowSeconds);
  }
};
