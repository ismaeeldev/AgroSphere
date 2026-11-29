import { limit } from "@/lib/rate-limit/limit";

// Per-IP limit on the public Contact form: 5 per 15 min, key `ratelimit:contact:{ip}`.
// Module 14.1: delegates to the shared limiter (lib/rate-limit/limit.ts); store errors still propagate (as before).
// The bot-filtering half of SRS 5.6's /contact row is the separate CAPTCHA service (Module 0.14).
export async function checkContactRateLimit(ip: string): Promise<boolean> {
  return (await limit({ prefix: "ratelimit:contact", key: ip, limit: 5, windowSec: 60 * 15 })).success;
}
