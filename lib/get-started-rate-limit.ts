import { Redis } from "@upstash/redis";

// Two distinctly-scoped limits for Module 4.5's two public, unauthenticated routes — reusing the
// Upstash sliding-window pattern from lib/reset-rate-limit.ts, with this sub-module's own
// `ratelimit:check-subdomain:*` / `ratelimit:resend-draft:*` key prefixes so these stay
// collision-free against every other independent Redis consumer on the same instance.
//
// check-subdomain fires on every keystroke (debounced client-side, but nothing stops a direct
// API hit bypassing the debounce) — a generous but real per-IP limit, since it's a low-cost read
// with no email/Resend cost attached.
//
// resend-draft-link sends a real email per request (Resend cost) and is a genuine spam/email-
// bombing vector against a real applicant's inbox — a materially STRICTER limit than
// check-subdomain's, both per-IP and per-email, per 4.5's Master Prompt step 7.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

async function checkAndIncrement(key: string, windowSeconds: number, maxRequests: number): Promise<boolean> {
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, windowSeconds);
  }
  return count <= maxRequests;
}

const CHECK_SUBDOMAIN_WINDOW_SECONDS = 60;
const CHECK_SUBDOMAIN_MAX_REQUESTS = 30; // ~1 every 2s — generous for genuine fast typing

export async function checkSubdomainRateLimit(ip: string): Promise<boolean> {
  return checkAndIncrement(`ratelimit:check-subdomain:${ip}`, CHECK_SUBDOMAIN_WINDOW_SECONDS, CHECK_SUBDOMAIN_MAX_REQUESTS);
}

const RESEND_DRAFT_WINDOW_SECONDS = 60 * 15;
const RESEND_DRAFT_MAX_REQUESTS = 3; // stricter than reset-password's 5 — this also costs a real Resend send

export async function checkResendDraftRateLimit(ip: string, email: string): Promise<boolean> {
  const [ipOk, emailOk] = await Promise.all([
    checkAndIncrement(`ratelimit:resend-draft:${ip}`, RESEND_DRAFT_WINDOW_SECONDS, RESEND_DRAFT_MAX_REQUESTS),
    checkAndIncrement(`ratelimit:resend-draft:${email}`, RESEND_DRAFT_WINDOW_SECONDS, RESEND_DRAFT_MAX_REQUESTS),
  ]);
  return ipOk && emailOk;
}
