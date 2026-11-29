import { NextRequest, NextResponse } from "next/server";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { encrypt, decrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME } from "@/lib/mfa-pending-cookie";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { replaceRecoveryCodes } from "@/lib/mfa-recovery";
import { withErrorHandling } from "@/lib/with-error-handling";

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/verify");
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
      { error: "state_conflict", message: "Your enrollment session expired. Start over.", retryable: false },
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
    return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });
  }

  // Module 6.1 final-audit fix — SERVER-side enforcement of 5.1's "already enrolled requires
  // password re-auth before a new secret" rule. That rule previously lived only in the
  // MfaEnrollment UI branch: POSTing /setup then /verify directly silently OVERWROTE an existing
  // owner's TOTP secret with no password — exactly the takeover path the ownership-transfer MFA
  // confirmation exists to stop. The conditional update only enrolls a user who is NOT currently
  // enrolled; re-enrollment must go through /api/dashboard/mfa/reset (password-gated) first.
  let recoveryCodes: string[] = [];
  const enrolled = await withTenantContext(guard.tenantId, async (tx) => {
    const r = await tx.user.updateMany({
      where: { id: session.user.id, mfaEnabled: false },
      data: { mfaEnabled: true, mfaSecret: encrypt(secret), sessionVersion: { increment: 1 } },
    });
    if (r.count === 1) {
      // DEC-2: 10 single-use recovery codes, atomic with the enrolment; shown to the user ONCE in this response.
      recoveryCodes = await replaceRecoveryCodes(session.user.id, tx);
      await tx.auditLog.create({
        data: {
          actorUserId: session.user.id,
          actorNameSnapshot: session.user.name ?? session.user.email ?? "staff",
          tenantId: guard.tenantId,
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

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
