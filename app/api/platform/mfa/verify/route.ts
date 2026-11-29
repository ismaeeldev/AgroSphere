import { NextRequest, NextResponse } from "next/server";
import { platformSessionCookie } from "@/lib/auth/platform-auth";
import { requirePlatformSessionApi } from "@/lib/guards/require-platform-session";
import { rotatePlatformSessions } from "@/lib/auth/platform-session-revocation";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { encrypt, decrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME } from "@/lib/mfa-pending-cookie";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { replaceRecoveryCodes } from "@/lib/mfa-recovery";
import { withErrorHandling } from "@/lib/with-error-handling";

async function handler(req: NextRequest) {
  const guard = await requirePlatformSessionApi();
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return mfaRateLimitedResponse(rateLimit) as NextResponse;
  }

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : undefined;
  if (!token) {
    return NextResponse.json(
      { error: "validation", message: "Enter the 6-digit code from your authenticator app.", retryable: false },
      { status: 400 }
    );
  }

  const pendingEncrypted = req.cookies.get(MFA_PENDING_COOKIE_NAME)?.value;
  if (!pendingEncrypted) {
    return NextResponse.json(
      {
        error: "state_conflict",
        message: "Your enrollment session expired. Start over.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  let secret: string;
  try {
    secret = decrypt(pendingEncrypted);
  } catch {
    return NextResponse.json(
      { error: "state_conflict", message: "Your enrollment session expired. Start over.", retryable: false },
      { status: 409 }
    );
  }

  const guard14 = await verifyTotpGuarded(secret, token, session.user.id);
  const throttled14 = totpGuardResponse(guard14);
  if (throttled14) return throttled14 as NextResponse;
  const valid = guard14.status === "ok";
  if (!valid) {
    // Deliberately does NOT clear/regenerate the pending-secret cookie — the user should be able
    // to retry against the SAME secret they just scanned, not be forced to re-scan a new QR code
    // after one mistyped digit.
    return NextResponse.json(
      { error: "invalid_code", message: "Incorrect code — try again.", retryable: true },
      { status: 400 }
    );
  }

  // Module 6.1 final audit — server-side enforcement of the "already enrolled requires password
  // re-auth first" rule (previously UI-only: a direct /setup + /verify call overwrote an existing
  // secret). Only a not-yet-enrolled account is enrolled here; re-enrollment goes through the
  // password-gated /api/platform/mfa/reset first. Same fix as app/api/dashboard/mfa/verify.
  let recoveryCodes: string[] = [];
  const enrolled = await withPlatformContext(async (tx) => {
    const r = await tx.user.updateMany({
      where: { id: session.user.id, mfaEnabled: false },
      data: { mfaEnabled: true, mfaSecret: encrypt(secret) },
    });
    if (r.count === 1) {
      // DEC-2: 10 single-use recovery codes, atomic with the enrolment; shown to the user ONCE in this response.
      recoveryCodes = await replaceRecoveryCodes(session.user.id, tx);
      // SA-012: enrolment is a credential-class change: kill every other session, keep (and MFA-stamp) this one.
      await rotatePlatformSessions(tx, session.user.id, req.cookies.get(platformSessionCookie.name)?.value, { mfaVerifiedNow: true });
      await tx.auditLog.create({
        data: {
          actorUserId: session.user.id,
          actorNameSnapshot: session.user.name ?? session.user.email ?? "platform-admin",
          tenantId: null,
          action: AUDIT_ACTIONS.ACCOUNT_MFA_ENROLLED,
          targetType: "User",
          targetId: session.user.id,
          metadata: {},
        },
      });
    }
    return r;
  });
  if (enrolled.count !== 1) {
    return NextResponse.json(
      {
        error: "state_conflict",
        message: "MFA is already enabled on this account. Confirm your password to reset it first.",
        retryable: false,
      },
      { status: 409 }
    );
  }

  const response = NextResponse.json({ ok: true, recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.delete(MFA_PENDING_COOKIE_NAME);
  return response;
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
