import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { hashPassword } from "@/lib/auth/password-hash";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";

import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { checkNewPasswordPolicy } from "@/lib/password-policy";

const schema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12).max(128) });

async function handler(req: NextRequest) {
  // Full guard pipeline (sessionVersion revocation, subdomain tenant-match, read-only
  // impersonation, suspended/deleted tenant) — see lib/guards/self-service.ts.
  const guard = await guardSelfServiceRoute(req, "/dashboard/account/password");
  if (!guard.ok) return guard.response;
  const session = guard.session;
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_input", message: "A valid new password (min 12 chars) is required.", retryable: false }, { status: 400 });
  }
  // SD-220 (audit C-001): common / equals-email / repeated-char denylist on staff password change too.
  const policy = checkNewPasswordPolicy(parsed.data.newPassword, session.user.email);
  if (!policy.ok) return NextResponse.json({ error: "weak_password", message: policy.message, retryable: false }, { status: 400 });

  // Per-user throttle on the current-password check (10 / 15 min).
  const rl = await limit({ prefix: "ratelimit:account-password", key: session.user.id, limit: 10, windowSec: 60 * 15 });
  if (!rl.success) {
    return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Try again later.") as NextResponse;
  }

  const tenantId = guard.tenantId;
  const result = await withTenantContext(tenantId, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: session.user.id }, select: { passwordHash: true } });
    const valid = user?.passwordHash ? await bcrypt.compare(parsed.data.currentPassword, user.passwordHash) : false;
    if (!valid) return false;
    const newHash = await hashPassword(parsed.data.newPassword);
    await tx.user.update({
      where: { id: session.user.id },
      data: { passwordHash: newHash, sessionVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: session.user.id,
        actorNameSnapshot: session.user.name ?? session.user.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.ACCOUNT_PASSWORD_CHANGED,
        targetType: "User",
        targetId: session.user.id,
        metadata: {},
      },
    });
    return true;
  });

  if (!result) {
    return NextResponse.json({ error: "invalid_credentials", message: "Current password is incorrect.", retryable: true }, { status: 401 });
  }
  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
