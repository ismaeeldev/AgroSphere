import { NextRequest, NextResponse } from "next/server";
import { auth as platformAuth } from "@/lib/auth/platform-auth";
import { withCsrfCheck } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { encrypt, decrypt } from "@/lib/encryption";
import { MFA_PENDING_COOKIE_NAME } from "@/lib/mfa-pending-cookie";
import { checkMfaVerifyRateLimit, verifyTotpCode } from "@/lib/mfa";

async function handler(req: NextRequest) {
  const session = await platformAuth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "unauthenticated", message: "Not signed in.", retryable: false },
      { status: 401 }
    );
  }

  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many attempts. Try again later.",
        retryable: true,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      },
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

  const valid = await verifyTotpCode(secret, token, session.user.id);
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
  const enrolled = await withPlatformContext((tx) =>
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

export const POST = withCsrfCheck(null, handler);
