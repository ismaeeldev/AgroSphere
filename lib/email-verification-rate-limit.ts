import { Redis } from "@upstash/redis";

// Module 7.5 — limits on SENDING verification emails (the resend endpoint AND signup's
// pending-duplicate resend branch), so neither can be used to spam an inbox. Same Upstash
// fixed-window pattern as lib/reset-rate-limit.ts / lib/back-in-stock-rate-limit.ts, with its own
// `ratelimit:verify-email:*` prefix (collision-free against every other Redis consumer).
//
// Keyed PER ACCOUNT — `(tenantId, normalized email)`, i.e. exactly one (email, tenantId) User row —
// plus a looser per-IP key. FAILS CLOSED: unlike back-in-stock (fail-open), the thing being limited
// here is outbound email to an address the requester may not own, so a Redis outage must not turn
// into unlimited sends. The caller surfaces a retryable "try again shortly".
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

export const VERIFY_EMAIL_WINDOW_SECONDS = 60 * 15;
export const VERIFY_EMAIL_MAX_PER_ACCOUNT = 3;
const MAX_PER_IP = 10;

async function hit(key: string, max: number): Promise<boolean> {
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, VERIFY_EMAIL_WINDOW_SECONDS);
  return count <= max;
}

/** true = allowed to send now. */
export async function checkVerificationEmailRateLimit(tenantId: string, email: string, ip: string): Promise<boolean> {
  try {
    const [accountOk, ipOk] = await Promise.all([
      hit(`ratelimit:verify-email:account:${tenantId}:${email.toLowerCase()}`, VERIFY_EMAIL_MAX_PER_ACCOUNT),
      hit(`ratelimit:verify-email:ip:${tenantId}:${ip}`, MAX_PER_IP),
    ]);
    return accountOk && ipOk;
  } catch (err) {
    console.error("[verify-email] rate-limit check failed; refusing to send", err);
    return false;
  }
}
