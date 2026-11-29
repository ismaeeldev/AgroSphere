import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { guardSelfServiceRoute } from "@/lib/guards/self-service";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { hashSessionToken } from "@/lib/auth/session-token";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// POST /api/dashboard/account/sign-out-others - F-433. Staff sign every OTHER device out (lost laptop, shared computer). Bumps sessionVersion, deletes
// every other session row, and re-stamps this one so the caller stays signed in. Audited with the number of sessions removed.
async function handler(req: NextRequest) {
  const guard = await guardSelfServiceRoute(req, "/dashboard/account/sign-out-others");
  if (!guard.ok) return guard.response;
  const session = guard.session;
  const rl = await limit({ prefix: "ratelimit:account-signout-others", key: session.user.id, limit: 10, windowSec: 60 * 15 });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Try again later.") as NextResponse;

  const token = (await cookies()).get(tenantSessionCookie.name)?.value;
  const currentHash = token ? hashSessionToken(token) : null;
  const tenantId = guard.tenantId;
  const revoked = await withTenantContext(tenantId, async (tx) => {
    const updated = await tx.user.update({ where: { id: session.user.id }, data: { sessionVersion: { increment: 1 } }, select: { sessionVersion: true } });
    const gone = await tx.session.deleteMany({ where: { userId: session.user.id, ...(currentHash ? { sessionToken: { not: currentHash } } : {}) } });
    if (currentHash) await tx.session.updateMany({ where: { userId: session.user.id, sessionToken: currentHash }, data: { sessionVersionAtCreation: updated.sessionVersion } });
    await tx.auditLog.create({
      data: { actorUserId: session.user.id, actorNameSnapshot: session.user.name ?? session.user.email ?? "staff", tenantId, action: AUDIT_ACTIONS.ACCOUNT_SESSIONS_REVOKED, targetType: "User", targetId: session.user.id, metadata: { otherSessionsRevoked: gone.count } },
    });
    return gone.count;
  });
  return NextResponse.json({ success: true, otherSessionsRevoked: revoked });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
