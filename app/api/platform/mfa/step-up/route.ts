import { NextRequest, NextResponse } from "next/server";
import { isRecoveryCodeShape } from "@/lib/mfa-recovery";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { decrypt } from "@/lib/encryption";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { stepUpBinder } from "@/lib/guards/step-up";
import { issueStepUpToken, STEP_UP_COOKIE_NAME, STEP_UP_COOKIE_OPTIONS, STEP_UP_TTL_SECONDS } from "@/lib/guards/require-recent-mfa";
import { checkMfaVerifyRateLimit, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13 (RX5) - issues the MFA step-up cookie (lib/guards/require-recent-mfa.ts) that the sensitive platform mutations require.
// POST { token: "123456" } -> 200 { ok: true, expiresInSeconds } + httpOnly SameSite=Strict cookie bound to THIS user, valid 10 minutes.
// Errors (standard {error,message,retryable}): 401/403 from the platform guard (session -> role -> enrolled MFA), 400 validation /
// invalid_code, 429 rate_limited (shared 10/15min limiter + the per-account TOTP backoff). A used code cannot be replayed.
async function handler(req: NextRequest) {
  let userId: string;
  try {
    const ctx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
    if (!ctx.session?.user?.id) {
      return NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
    }
    userId = ctx.session.user.id;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const rateLimit = await checkMfaVerifyRateLimit(userId);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many attempts. Try again later.", retryable: true, retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429, headers: rateLimit.retryAfterSeconds ? { "Retry-After": String(rateLimit.retryAfterSeconds) } : undefined }
    );
  }

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^\d{6}$/.test(token) && !isRecoveryCodeShape(token)) {
    return NextResponse.json({ error: "validation", message: "Enter the 6-digit code from your authenticator app.", retryable: false }, { status: 400 });
  }

  const user = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true, mfaSecret: true } }));
  let secret: string;
  try {
    if (!user?.mfaEnabled || !user.mfaSecret) throw new Error("not enrolled");
    secret = decrypt(user.mfaSecret);
  } catch {
    return NextResponse.json({ error: "mfa_required", message: "Multi-factor authentication is required.", retryable: false }, { status: 403 });
  }

  const guard = await verifyTotpGuarded(secret, token, userId, undefined, { allowRecovery: true });
  const throttled = totpGuardResponse(guard);
  if (throttled) return throttled as NextResponse;
  if (guard.status !== "ok") {
    return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });
  }

  const binder = stepUpBinder(req);
  if (!binder) return NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
  const res = NextResponse.json({ ok: true, expiresInSeconds: STEP_UP_TTL_SECONDS }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(STEP_UP_COOKIE_NAME, issueStepUpToken(userId, binder), STEP_UP_COOKIE_OPTIONS);
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
