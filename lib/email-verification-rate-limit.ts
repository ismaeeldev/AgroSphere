import { limit } from "@/lib/rate-limit/limit";

// Module 7.5 - limits on SENDING verification emails (resend endpoint, signup's pending-duplicate resend, 10.5's
// email-change). Keyed PER ACCOUNT `ratelimit:verify-email:account:{tenantId}:{email}` (3 per 15 min) plus a looser
// `ratelimit:verify-email:ip:{tenantId}:{ip}` (10 per 15 min). FAILS CLOSED on a store outage: the thing limited is
// outbound email to an address the requester may not own. Module 14.1: shared limiter.
export const VERIFY_EMAIL_WINDOW_SECONDS = 60 * 15;
export const VERIFY_EMAIL_MAX_PER_ACCOUNT = 3;
const MAX_PER_IP = 10;

/** true = allowed to send now. */
export async function checkVerificationEmailRateLimit(tenantId: string, email: string, ip: string): Promise<boolean> {
  try {
    const [accountOk, ipOk] = await Promise.all([
      // F-2425: during a shared-store outage the limit falls back to this instance's memory, so a signup still gets its verification mail (throttled per instance).
      limit({ prefix: "ratelimit:verify-email:account", key: `${tenantId}:${email.toLowerCase()}`, limit: VERIFY_EMAIL_MAX_PER_ACCOUNT, windowSec: VERIFY_EMAIL_WINDOW_SECONDS, onError: "memory" }),
      limit({ prefix: "ratelimit:verify-email:ip", key: `${tenantId}:${ip}`, limit: MAX_PER_IP, windowSec: VERIFY_EMAIL_WINDOW_SECONDS, onError: "memory" }),
    ]);
    return accountOk.success && ipOk.success;
  } catch (err) {
    console.error("[verify-email] rate-limit check failed; refusing to send", err);
    return false;
  }
}
