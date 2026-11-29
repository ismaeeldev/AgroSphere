import { NextRequest, NextResponse } from "next/server";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { decrypt } from "@/lib/encryption";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { replaceRecoveryCodes } from "@/lib/mfa-recovery";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// DEC-2: regenerate a tenant staff member's 10 recovery codes. POST { token } = a CURRENT authenticator code (recovery codes are not accepted here).
// The old set is invalidated atomically; audited. Same shared rate limit + TOTP backoff as every verify.
async function handler(req: NextRequest) {
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/recovery-codes");
  if (!guard.ok) return guard.response;
  const session = guard.session;
  const userId = session.user.id;

  const rateLimit = await checkMfaVerifyRateLimit(userId);
  if (!rateLimit.allowed) return mfaRateLimitedResponse(rateLimit) as NextResponse;

  const body = await req.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (!/^\d{6}$/.test(token)) {
    return NextResponse.json({ error: "validation", message: "Enter the 6-digit code from your authenticator app.", retryable: false }, { status: 400 });
  }
  const user = await withTenantContext(guard.tenantId, (tx) => tx.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true, mfaSecret: true } }));
  let secret: string;
  try {
    if (!user?.mfaEnabled || !user.mfaSecret) throw new Error("not enrolled");
    secret = decrypt(user.mfaSecret);
  } catch {
    return NextResponse.json({ error: "mfa_required", message: "Set up two-factor authentication first.", retryable: false }, { status: 403 });
  }
  const g = await verifyTotpGuarded(secret, token, userId);
  const throttled = totpGuardResponse(g);
  if (throttled) return throttled as NextResponse;
  if (g.status !== "ok") return NextResponse.json({ error: "invalid_code", message: "Incorrect code — try again.", retryable: true }, { status: 400 });

  const recoveryCodes = await withTenantContext(guard.tenantId, async (tx) => {
    const codes = await replaceRecoveryCodes(userId, tx);
    await tx.auditLog.create({
      data: { actorUserId: userId, actorNameSnapshot: session.user.name ?? session.user.email ?? "staff", tenantId: guard.tenantId, action: AUDIT_ACTIONS.ACCOUNT_MFA_RECOVERY_CODES_REGENERATED, targetType: "User", targetId: userId, metadata: {} },
    });
    return codes;
  });
  return NextResponse.json({ ok: true, recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
