import { Redis } from "@upstash/redis";

// A narrow, early rate limit on the password-reset-request endpoint specifically, per SRS 5.1.9
// point 4. The full systematic rate-limiting infrastructure across every endpoint is Module
// 14.1's job — this is a bare, working sliding-window limit on one sensitive route, built now
// rather than leaving it fully unprotected until Module 14.
//
// Key-prefix convention `ratelimit:reset:{ip}` / `ratelimit:reset:{email}` — Module 3.2's
// tenant-resolution cache uses its own `tenant:{subdomain}` prefix on the SAME Upstash instance;
// this distinct, purpose-prefixed convention guarantees these independent Redis consumers can
// never collide on the same key by coincidence, now or as Module 14.1 adds more key types later.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const WINDOW_SECONDS = 60 * 15; // 15-minute sliding window
const MAX_REQUESTS = 5;

async function checkAndIncrement(key: string): Promise<boolean> {
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, WINDOW_SECONDS);
  }
  return count <= MAX_REQUESTS;
}

// Returns true if the request is within limits (by BOTH IP and email), false if rate-limited.
export async function checkResetRateLimit(ip: string, email: string): Promise<boolean> {
  const [ipOk, emailOk] = await Promise.all([
    checkAndIncrement(`ratelimit:reset:${ip}`),
    checkAndIncrement(`ratelimit:reset:${email}`),
  ]);
  return ipOk && emailOk;
}
