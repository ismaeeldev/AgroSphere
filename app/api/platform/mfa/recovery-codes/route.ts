import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { withPlatformContext } from "@/lib/auth-db";
import { decrypt } from "@/lib/encryption";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { replaceRecoveryCodes } from "@/lib/mfa-recovery";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// DEC-2: regenerate the platform account's 10 recovery codes. POST { token } = a CURRENT authenticator code (a recovery code is NOT accepted
// here, so a leaked old code cannot mint a new set). The old set is invalidated atomically. Same shared rate limit + TOTP backoff as every verify.
async function handler(req: NextRequest) {
  let userId: string;
  let actorName = "platform-admin";
  try {
    const ctx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
    if (!ctx.session?.user?.id) return NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
    userId = ctx.session.user.id;
    actorName = ctx.session.user.name ?? ctx.session.user.email ?? actorName;
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const rateLimit = await checkMfaVerifyRateLimit(userId);
  if (!rateLimit.allowed) return mfaRateLimitedResponse(rateLimit) as NextResponse;

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^\d{6}$/.test(token)) {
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
  const guard = await verifyTotpGuarded(secret, token, userId);
  const throttled = totpGuardResponse(guard);
  if (throttled) return throttled as NextResponse;
  if (guard.status !== "ok") return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });

  const recoveryCodes = await withPlatformContext(async (tx) => {
    const codes = await replaceRecoveryCodes(userId, tx);
    await tx.auditLog.create({
      data: { actorUserId: userId, actorNameSnapshot: actorName, tenantId: null, action: AUDIT_ACTIONS.ACCOUNT_MFA_RECOVERY_CODES_REGENERATED, targetType: "User", targetId: userId, metadata: {} },
    });
    return codes;
  });
  return NextResponse.json({ ok: true, recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
