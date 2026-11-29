import { limit } from "@/lib/rate-limit/limit";

// Password-reset-request limit (SRS 5.1.9 / 5.6 row 5): 5 per 15 min, BOTH per IP and per email, keys
// `ratelimit:reset:{ip}` / `ratelimit:reset:{email}`. Module 14.1: shared limiter; store errors still propagate.
const WINDOW_SECONDS = 60 * 15;
export const RESET_RATE_WINDOW_SECONDS = WINDOW_SECONDS; // the 429 body/Retry-After states this wait
const MAX_REQUESTS = 5;

const hit = (key: string) => limit({ prefix: "ratelimit:reset", key, limit: MAX_REQUESTS, windowSec: WINDOW_SECONDS });

// Returns true if the request is within limits (by BOTH IP and email), false if rate-limited.
export async function checkResetRateLimit(ip: string, email: string): Promise<boolean> {
  const [ipOk, emailOk] = await Promise.all([hit(ip), hit(email.trim().toLowerCase())]); // case variants share one bucket
  return ipOk.success && emailOk.success;
}

// SRS 5.6 "Password reset request/confirm": the confirm step is limited per IP (the token is the only other identifier it carries, so
// there is no email to key on). 10 attempts / 15 min; token guessing is infeasible anyway, this closes the spec row and bounds hashing cost.
export async function checkResetConfirmRateLimit(ip: string): Promise<boolean> {
  const r = await limit({ prefix: "ratelimit:reset-confirm", key: ip, limit: 10, windowSec: WINDOW_SECONDS });
  return r.success;
}

// Per-tenant ceiling on reset REQUESTS (a flood against one store's staff/customers from many IPs and emails): 60 / 15 min.
export async function checkResetTenantLimit(tenantId: string): Promise<boolean> {
  const r = await limit({ prefix: "ratelimit:reset-tenant", key: tenantId, limit: 60, windowSec: WINDOW_SECONDS });
  return r.success;
}

// Per-link attempt counter on CONFIRM (keyed by the token's hash, never the raw token): 10 tries / 15 min per link, so one stolen or
// guessed-at link cannot be hammered with password candidates or races.
export async function checkResetTokenAttempts(tokenHash: string): Promise<boolean> {
  const r = await limit({ prefix: "ratelimit:reset-token", key: tokenHash, limit: 10, windowSec: WINDOW_SECONDS });
  return r.success;
}
