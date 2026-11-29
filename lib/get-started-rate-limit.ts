import { limit } from "@/lib/rate-limit/limit";

// Module 4.5's two public routes (Module 14.1: shared limiter, store errors still propagate).
//   check-subdomain: `ratelimit:check-subdomain:{ip}`, 30 per 60 s (low-cost read, generous).
//   resend-draft-link: `ratelimit:resend-draft:{ip}` and `ratelimit:resend-draft:{email}`, 3 per 15 min each
//   (also costs a real Resend send, so materially stricter).
export async function checkSubdomainRateLimit(ip: string): Promise<boolean> {
  return (await limit({ prefix: "ratelimit:check-subdomain", key: ip, limit: 30, windowSec: 60 })).success;
}

const RESEND_DRAFT_WINDOW_SECONDS = 60 * 15;
const RESEND_DRAFT_MAX_REQUESTS = 3;

export async function checkResendDraftRateLimit(ip: string, email: string): Promise<boolean> {
  const hit = (key: string) =>
    limit({ prefix: "ratelimit:resend-draft", key, limit: RESEND_DRAFT_MAX_REQUESTS, windowSec: RESEND_DRAFT_WINDOW_SECONDS });
  const [ipOk, emailOk] = await Promise.all([hit(ip), hit(email.trim().toLowerCase())]); // D-003: case variants must share one bucket
  return ipOk.success && emailOk.success;
}

// Module 14 audit - the two remaining PUBLIC signup-wizard writes had no route-level limit (only the generic edge "api"
// rule, 600/min/IP, fail-open): save-draft creates a DB row per cookie-less call, and submit creates a Tenant row, emails the
// platform owner and emails an ARBITRARY applicant-supplied address (an email-bombing vector). Keys:
//   ratelimit:get-started-draft:{ip}            60 per 15 min  (a real applicant saves ~4-8 times; fails open: best effort)
//   ratelimit:get-started-submit:ip:{ip}         5 per hour
//   ratelimit:get-started-submit:email:{email}   3 per hour     (case-insensitive)
export async function checkDraftSaveRateLimit(ip: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = await limit({ prefix: "ratelimit:get-started-draft", key: ip, limit: 60, windowSec: 60 * 15, onError: "open", logTag: "get-started-draft" });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}

// F-107: the per-applicant budget is the per-EMAIL bucket (tight); the per-IP bucket is only a flood guard and is wide enough for a shared office or
// carrier-grade NAT with many real applicants behind one address.
export const SUBMIT_PER_IP_PER_HOUR = 20;
export const SUBMIT_PER_EMAIL_PER_HOUR = 3;
export async function checkApplicationSubmitRateLimit(ip: string, email: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const [byIp, byEmail] = await Promise.all([
    limit({ prefix: "ratelimit:get-started-submit", key: `ip:${ip}`, limit: SUBMIT_PER_IP_PER_HOUR, windowSec: 3600, onError: "memory", logTag: "get-started-submit" }),
    limit({ prefix: "ratelimit:get-started-submit", key: `email:${email.trim().toLowerCase()}`, limit: SUBMIT_PER_EMAIL_PER_HOUR, windowSec: 3600, onError: "memory", logTag: "get-started-submit" }),
  ]);
  return {
    allowed: byIp.success && byEmail.success,
    retryAfterSeconds: Math.max(byIp.retryAfterSeconds, byEmail.retryAfterSeconds),
  };
}
