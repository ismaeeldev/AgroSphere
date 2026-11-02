import { generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";
import { Redis } from "@upstash/redis";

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

async function wasCodeAlreadyAccepted(userId: string, code: string): Promise<boolean> {
  const key = `mfa:used-code:${userId}:${code}`;
  const existed = await redis.get(key);
  return existed !== null;
}

async function markCodeAccepted(userId: string, code: string): Promise<void> {
  const key = `mfa:used-code:${userId}:${code}`;
  await redis.set(key, "1", { ex: REPLAY_TTL_SECONDS });
}

// verifyTotpCode is intentionally synchronous-looking in the spec (`verifyTotpCode(secret, code):
// boolean`) but anti-replay requires a DB/cache round trip, so this is async — every call site in
// this codebase already awaits guard/route logic, so this is not a breaking shape change for any
// real caller. userId is required so the per-user replay-tracking key can be formed; pass the
// acting user's own id (the person whose secret is being verified).
export async function verifyTotpCode(secret: string, code: string, userId: string): Promise<boolean> {
  const result = await verify({ secret, token: code });
  if (!result.valid) return false;

  if (await wasCodeAlreadyAccepted(userId, code)) {
    return false; // valid code, but already consumed once — reject the replay
  }
  await markCodeAccepted(userId, code);
  return true;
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
  const key = `ratelimit:mfa-verify:${userId}`;
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, RATE_WINDOW_SECONDS);
  }
  if (count <= RATE_MAX_ATTEMPTS) return { allowed: true };

  const ttl = await redis.ttl(key);
  return { allowed: false, retryAfterSeconds: ttl > 0 ? ttl : RATE_WINDOW_SECONDS };
}
