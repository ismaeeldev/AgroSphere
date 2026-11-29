import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { checkMfaVerifyRateLimit, mfaRateLimitedResponse, totpGuardResponse, verifyTotpGuarded } from "@/lib/mfa";
import { decrypt } from "@/lib/encryption";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/mfa/reset");
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const rateLimit = await checkMfaVerifyRateLimit(session.user.id);
  if (!rateLimit.allowed) {
    return mfaRateLimitedResponse(rateLimit) as NextResponse;
  }

  const body = await req.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : undefined;
  if (!password) {
    return NextResponse.json({ error: "validation", message: "Enter your password to continue.", retryable: false }, { status: 400 });
  }

  const tenantId = guard.tenantId;
  const user = await withTenantContext(tenantId, (tx) =>
    tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true, mfaEnabled: true, mfaSecret: true } })
  );
  const valid = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!valid) {
    return NextResponse.json({ error: "invalid_credentials", message: "Incorrect password.", retryable: true }, { status: 401 });
  }

  // An enrolled account must also prove possession of the authenticator: password alone is not enough.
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
        { error: "mfa_required", message: "Your MFA enrollment is invalid. Contact the store owner or support.", retryable: false },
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

  await withTenantContext(tenantId, async (tx) => {
    await tx.user.update({
      where: { id: session.user.id },
      data: { mfaEnabled: false, mfaSecret: null, sessionVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: session.user.id,
        actorNameSnapshot: session.user.name ?? session.user.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.ACCOUNT_MFA_RESET,
        targetType: "User",
        targetId: session.user.id,
        metadata: {},
      },
    });
  });

  return NextResponse.json({ ok: true });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
