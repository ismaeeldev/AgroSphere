import { generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";
import { Redis } from "@upstash/redis";
import { limit } from "@/lib/rate-limit/limit";
import { totpBackoff } from "@/lib/rate-limit/backoff";
import { rateLimitedBody, rateLimitedResponse } from "@/lib/rate-limit/response";
import type { CounterStore } from "@/lib/rate-limit/store";
import { consumeRecoveryCode, isRecoveryCodeShape, recordRecoveryCodeUse } from "@/lib/mfa-recovery";

// Module 6.1 — extracted from Module 5.1's inline page logic (app/(platform)/super-admin/
// mfa-setup/page.tsx + components/platform/mfa/MfaSetupClient.tsx) so both the refactored
// Super Admin MFA-setup page AND this module's Dashboard account page / ownership-transfer flow
// share ONE implementation, per this module's Master Prompt step 8. Do not reimplement TOTP
// generation/verification a second time anywhere else in the codebase.

export function generateTotpSecret(): string {
  return generateSecret();
}

export async function getTotpQrCodeUrl(secret: string, accountLabel: string): Promise<string> {
  const uri = generateURI({ issuer: "AgroSphere", label: accountLabel, secret });
  return QRCode.toDataURL(uri);
}

// Anti-replay tracking — Pass II item 9's gap: raw otplib `verify()` alone accepts the SAME
// valid code repeatedly within its time-step window, which is a real TOTP replay vulnerability
// (an attacker who captures one valid code in transit could resubmit it). Tracked per-user in
// Redis (same Upstash instance as lib/mfa-rate-limit.ts), keyed by the exact code string so only
// an EXACT repeat of an already-accepted code is rejected — a different valid code in the same
// 30s window (e.g. the user's authenticator legitimately generating a fresh one) is unaffected.
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

const REPLAY_TTL_SECONDS = 90; // comfortably covers otplib's default +/-1 step window at 30s/step

// Module 14 audit: ONE atomic `SET key 1 NX EX` claims the code. The previous GET-then-SET let N concurrent requests
// carrying the same captured code all pass the check before any of them marked it (a real replay window).
async function claimCodeOnce(userId: string, code: string): Promise<boolean> {
  const key = `mfa:used-code:${userId}:${code}`;
  const set = await redis.set(key, "1", { nx: true, ex: REPLAY_TTL_SECONDS });
  return set === "OK";
}

// verifyTotpCode is intentionally synchronous-looking in the spec (`verifyTotpCode(secret, code):
// boolean`) but anti-replay requires a DB/cache round trip, so this is async — every call site in
// this codebase already awaits guard/route logic, so this is not a breaking shape change for any
// real caller. userId is required so the per-user replay-tracking key can be formed; pass the
// acting user's own id (the person whose secret is being verified).
export async function verifyTotpCode(secret: string, code: string, userId: string): Promise<boolean> {
  // otplib v13 defaults to NO tolerance (only the current 30s step): a code read late in its step and submitted a few seconds
  // later (typing time + network + slow server) was rejected as "incorrect". Accept the adjacent steps (+/-30s, RFC 6238 s5.2);
  // the exact-code replay store below still makes each accepted code single-use.
  if (!/^\d{6}$/.test(code)) return false; // otplib throws on a malformed token; anything but 6 digits is simply wrong
  const result = await verify({ secret, token: code, epochTolerance: 30 });
  if (!result.valid) return false;

  return claimCodeOnce(userId, code); // false = valid code, but already consumed once: reject the replay
}

export interface MfaRateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

const RATE_WINDOW_SECONDS = 60 * 15; // 10 attempts / 15 min, per 5.1's already-audited behavior
const RATE_MAX_ATTEMPTS = 10;

// Shared rate-limit check — both the refactored Super Admin mfa-setup page's verify route and
// this module's Dashboard account-page / ownership-transfer MFA verification call THIS function,
// not a second, independent reimplementation (lib/mfa-rate-limit.ts's old standalone copy is
// superseded by this one; see refactor note in docs/PROJECT-STATE.md).
export async function checkMfaVerifyRateLimit(userId: string): Promise<MfaRateLimitResult> {
  // Module 14.1: shared limiter, key ratelimit:mfa-verify:{userId} (10 / 15 min, store errors propagate as before).
  const r = await limit({ prefix: "ratelimit:mfa-verify", key: userId, limit: RATE_MAX_ATTEMPTS, windowSec: RATE_WINDOW_SECONDS });
  return r.success ? { allowed: true } : { allowed: false, retryAfterSeconds: r.retryAfterSeconds };
}

/** The standard 429 (top-level retryAfterSeconds + Retry-After header) for a refused checkMfaVerifyRateLimit. */
export function mfaRateLimitedResponse(r: MfaRateLimitResult): Response {
  return rateLimitedResponse(r.retryAfterSeconds ?? RATE_WINDOW_SECONDS, "Too many attempts. Try again later.");
}

// Module 14.1 (SRS 5.6 row 4) - per-account TOTP brute-force backoff, SEPARATE from the login-password counter
// (ratelimit:login:*) so a TOTP lockout never blocks the password step and vice versa. Every route that verifies a
// TOTP code calls verifyTotpGuarded (lock check -> verify -> record outcome).
export type TotpGuardResult =
  | { status: "ok"; viaRecovery?: boolean }
  | { status: "invalid"; failures: number; retryAfterSeconds: number }
  | { status: "locked"; retryAfterSeconds: number };

// DEC-2: with opts.allowRecovery a 10-character recovery code is accepted in place of the TOTP, through the SAME lock check and failure/success
// accounting (a wrong recovery code counts as a failed attempt). Enrolment verification never passes allowRecovery.
export async function verifyTotpGuarded(secret: string, code: string, userId: string, store?: CounterStore, opts: { allowRecovery?: boolean } = {}): Promise<TotpGuardResult> {
  const backoff = totpBackoff(store);
  const state = await backoff.check(userId);
  if (state.locked) return { status: "locked", retryAfterSeconds: state.retryAfterSeconds };
  const viaRecovery = !!opts.allowRecovery && isRecoveryCodeShape(code);
  const valid = viaRecovery ? await consumeRecoveryCode(userId, code) : await verifyTotpCode(secret, code, userId);
  if (valid) {
    await backoff.recordSuccess(userId);
    if (viaRecovery) await recordRecoveryCodeUse(userId);
    return viaRecovery ? { status: "ok", viaRecovery: true } : { status: "ok" };
  }
  const after = await backoff.recordFailure(userId);
  return { status: "invalid", failures: after.failures, retryAfterSeconds: after.retryAfterSeconds };
}

export function totpLockedBody(retryAfterSeconds: number) {
  return rateLimitedBody(retryAfterSeconds, "Too many incorrect codes. Try again in " + (retryAfterSeconds < 60 ? Math.max(1, Math.ceil(retryAfterSeconds)) + " seconds" : Math.ceil(retryAfterSeconds / 60) + " minute" + (retryAfterSeconds > 60 ? "s" : "")) + ".");
}

/** 429 when the guard is locked, or when THIS failure tripped the lock; null = caller keeps its own 400/ok handling. */
export function totpGuardResponse(r: TotpGuardResult): Response | null {
  const wait = r.status === "locked" ? r.retryAfterSeconds : r.status === "invalid" ? r.retryAfterSeconds : 0;
  if (wait <= 0) return null;
  return new Response(JSON.stringify(totpLockedBody(wait)), {
    status: 429,
    headers: { "content-type": "application/json", "Retry-After": String(wait) },
  });
}
