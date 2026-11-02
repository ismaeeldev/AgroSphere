import { Redis } from "@upstash/redis";

// Per-IP limit on the public, unauthenticated Contact form — reusing the Upstash sliding-window
// pattern from lib/reset-rate-limit.ts / lib/get-started-rate-limit.ts, with this route's own
// `ratelimit:contact:*` key prefix so it stays collision-free against every other independent
// Redis consumer on the same instance (tenant:*, ratelimit:reset:*, ratelimit:check-subdomain:*,
// ratelimit:resend-draft:*).
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const WINDOW_SECONDS = 60 * 15;
const MAX_REQUESTS = 5;

export async function checkContactRateLimit(ip: string): Promise<boolean> {
  const key = `ratelimit:contact:${ip}`;
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, WINDOW_SECONDS);
  }
  return count <= MAX_REQUESTS;
}
