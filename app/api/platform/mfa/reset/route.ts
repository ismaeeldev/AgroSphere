import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { platformSessionCookie } from "@/lib/auth/platform-auth";
import { requirePlatformSessionApi } from "@/lib/guards/require-platform-session";
import { rotatePlatformSessions } from "@/lib/auth/platform-session-revocation";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { decrypt } from "@/lib/encryption";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Re-enrollment entry point ("I lost my phone") — requires the user to re-prove their password
// before this route flips mfaEnabled back to false, which is what lets the page's "already
// enabled" gate fall through to the first-time enrollment UI again. Without this re-auth step,
// anyone with a hijacked, already-authenticated browser session (no password needed) could
// silently downgrade MFA protection on the account — the whole point of a hard MFA gate is
// defeated if disabling it doesn't itself require re-proving identity.
async function handler(req: NextRequest) {
  const guard = await requirePlatformSessionApi();
  if (!guard.ok) return guard.response;
  const session = guard.session;

  // Same account-level rate limit as code verification — a password re-auth endpoint is just as
  // real a brute-force surface as the TOTP check itself.
  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return mfaRateLimitedResponse(rateLimit) as NextResponse;
  }

  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : undefined;
  if (!password) {
    return NextResponse.json(
      { error: "validation", message: "Enter your password to continue.", retryable: false },
      { status: 400 }
    );
  }

  const user = await withPlatformContext((tx) =>
    tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true, mfaEnabled: true, mfaSecret: true } })
  );
  const valid = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!valid) {
    return NextResponse.json(
      { error: "invalid_credentials", message: "Incorrect password.", retryable: true },
      { status: 401 }
    );
  }

  // An enrolled account must ALSO prove possession of the authenticator (same rule as the tenant dashboard reset): a stolen
  // password + a hijacked session must not be enough to strip the second factor off a platform account.
  if (user?.mfaEnabled) {
    const totp = typeof body?.totp === "string" ? body.totp.trim() : "";
    if (!totp) {
      return NextResponse.json(
        { error: "totp_required", message: "Enter the 6-digit code from your authenticator app.", retryable: false },
        { status: 400 }
      );
    }
    let secret: string;
    try {
      secret = decrypt(user.mfaSecret ?? "");
    } catch {
      return NextResponse.json(
        { error: "mfa_required", message: "Your MFA enrollment is invalid. Ask another platform owner for help.", retryable: false },
        { status: 403 }
      );
    }
    const g = await verifyTotpGuarded(secret, totp, session.user.id, undefined, { allowRecovery: true });
    const throttled = totpGuardResponse(g);
    if (throttled) return throttled as NextResponse;
    if (g.status !== "ok") {
      return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });
    }
  }

  await withPlatformContext(async (tx) => {
    await tx.user.update({ where: { id: session.user.id }, data: { mfaEnabled: false, mfaSecret: null } });
    // SA-012: every other session of this account dies; this one stays (re-stamped, MFA-unverified) so enrolment can continue.
    await rotatePlatformSessions(tx, session.user.id, req.cookies.get(platformSessionCookie.name)?.value, { mfaVerifiedNow: false });
    await tx.auditLog.create({
      data: {
        actorUserId: session.user.id,
        actorNameSnapshot: session.user.name ?? session.user.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.ACCOUNT_MFA_RESET,
        targetType: "User",
        targetId: session.user.id,
        metadata: {},
      },
    });
  });

  return NextResponse.json({ ok: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
