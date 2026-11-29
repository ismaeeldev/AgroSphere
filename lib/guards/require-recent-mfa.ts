import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

// Module 13 (RX5) - MFA STEP-UP for sensitive platform actions (grace period / plan price / feature flag edits, staff invite/remove,
// seed + legal publish, moderation reject, tenant suspend/delete/impersonate). Login-time MFA proves the session started with a second
// factor; step-up proves the operator is still at the keyboard: a short-lived (10 min) HMAC-signed httpOnly cookie that is bound to the
// user id and issued ONLY after a successful TOTP check (the issuing endpoint verifies the code with verifyTotpGuarded, then sets this
// cookie). The token carries no secret: `<userId>.<issuedAtSeconds>.<hmac>`; a token for another user, an expired or a future-dated
// token, or any tampering is rejected. Handlers call requireRecentMfa() AFTER guardSuperAdminRoute and return its response when non-null;
// clients treat error "mfa_step_up_required" by opening the code dialog, calling the issuing endpoint and retrying.
export const STEP_UP_COOKIE_NAME = "agrosphere.platform-mfa-stepup";
export const STEP_UP_TTL_SECONDS = 10 * 60;
export const STEP_UP_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: STEP_UP_TTL_SECONDS,
};

// SA-A-06: no hard-coded fallback secret in ANY environment (the old "dev-only-insecure-secret" would have accepted forgeable step-up cookies on
// a staging deployment run with a non-production NODE_ENV and no AUTH_SECRET). Unset or short secret = refuse to sign or verify.
export function stepUpSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.AUTH_SECRET ?? env.NEXTAUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET is not set (or shorter than 16 chars); refusing to sign/verify MFA step-up tokens.");
  return s;
}

// SA-A-06: the proof is bound to the user AND to the platform session it was issued in (binder = the stored HMAC of the session token, never the raw
// token): a step-up cookie replayed next to a different session (stolen cookie jar, a second login, a post-reset session) verifies as false.
// It stays multi-use for its 10-minute window on purpose: the operator confirms once, then runs a short sequence of sensitive actions; single-use
// would demand a fresh authenticator code per click. The cookie is httpOnly + SameSite=Strict and every mutation is CSRF-origin checked.
const mac = (userId: string, issuedAt: number, binder: string) => createHmac("sha256", stepUpSecret()).update(`stepup:${userId}:${issuedAt}:${binder}`).digest("hex");

export function issueStepUpToken(userId: string, binder: string, now: Date = new Date()): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return `${userId}.${issuedAt}.${mac(userId, issuedAt, binder)}`;
}

export function verifyStepUpToken(token: string | undefined | null, userId: string, binder: string | null | undefined, now: Date = new Date(), ttlSeconds = STEP_UP_TTL_SECONDS): boolean {
  if (!token || !userId || !binder) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [uid, ts, given] = parts;
  if (uid !== userId || !/^\d{1,12}$/.test(ts) || !/^[0-9a-f]{64}$/.test(given)) return false; // strict hex: an odd-length tail used to be silently truncated by Buffer.from
  const issuedAt = Number(ts);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (issuedAt > nowSec + 5 || nowSec - issuedAt > ttlSeconds) return false;
  const want = Buffer.from(mac(userId, issuedAt, binder), "hex");
  const got = Buffer.from(given, "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}

/** null = step-up is fresh, proceed. Otherwise the 403 response to return (standard {error,message,retryable} shape). */
export function requireRecentMfa(userId: string | undefined | null, cookieValue: string | undefined | null, binder: string | null | undefined, now: Date = new Date()): NextResponse | null {
  if (userId && verifyStepUpToken(cookieValue, userId, binder, now)) return null;
  return NextResponse.json(
    { error: "mfa_step_up_required", message: "Confirm your authenticator code to continue with this action.", retryable: false },
    { status: 403, headers: { "Cache-Control": "no-store" } }
  );
}
