import { NextRequest, NextResponse } from "next/server";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { encrypt, decrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME } from "@/lib/mfa-pending-cookie";
import { checkMfaVerifyRateLimit, verifyTotpCode } from "@/lib/mfa";

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/verify");
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many attempts. Try again later.", retryable: true, retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429 }
    );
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

  const valid = await verifyTotpCode(secret, token, session.user.id);
  if (!valid) {
    return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });
  }

  // Module 6.1 final-audit fix — SERVER-side enforcement of 5.1's "already enrolled requires
  // password re-auth before a new secret" rule. That rule previously lived only in the
  // MfaEnrollment UI branch: POSTing /setup then /verify directly silently OVERWROTE an existing
  // owner's TOTP secret with no password — exactly the takeover path the ownership-transfer MFA
  // confirmation exists to stop. The conditional update only enrolls a user who is NOT currently
  // enrolled; re-enrollment must go through /api/dashboard/mfa/reset (password-gated) first.
  const enrolled = await withTenantContext(guard.tenantId, (tx) =>
    tx.user.updateMany({
      where: { id: session.user.id, mfaEnabled: false },
      data: { mfaEnabled: true, mfaSecret: encrypt(secret) },
    })
  );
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

  const response = NextResponse.json({ ok: true });
  response.cookies.delete(MFA_PENDING_COOKIE_NAME);
  return response;
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
