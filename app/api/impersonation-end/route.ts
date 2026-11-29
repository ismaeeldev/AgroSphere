import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { withCsrfCheck } from "@/lib/csrf";
import { auth, tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { hashSessionToken } from "@/lib/auth/session-token";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 5.4 — the "[End Session]" banner control's endpoint. Because the impersonation "token"
// IS a Session row (not a JWT), ending it is a direct row delete — the very next getServerSession
// call then finds no valid session, the same mechanism requireSession's sessionVersion check
// already relies on. No guardDashboardRoute composition here: this must work for ANY active
// impersonation session (the ADMIN's own tenant-auth session, which never carries a tenant role
// requireRole could check), so it reads the raw tenant-auth session directly instead.
async function handler(_req: NextRequest) {
  const session = await auth();
  if (!session?.user?.isImpersonation || !session.user.impersonationSessionId) {
    return NextResponse.json(
      { error: "forbidden", message: "No active impersonation session.", retryable: false },
      { status: 403 }
    );
  }

  const impersonationSessionId = session.user.impersonationSessionId;
  const actorId = session.user.id;
  const tenantId = session.user.impersonationTenantId;

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(tenantSessionCookie.name)?.value;

  // ImpersonationSession is append-only at the application layer except for this ONE explicit
  // field, set exactly once on end — never otherwise updated/deleted, per SRS 2.2.2a.
  await withPlatformContext(async (tx) => {
    await tx.impersonationSession.update({
      where: { id: impersonationSessionId },
      data: { endedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actorId,
        actorNameSnapshot: session.user.name ?? session.user.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.IMPERSONATION_END,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { impersonationSessionId },
      },
    });
  });

  // Delete (not expire) the Session row itself — immediate invalidation, no denylist needed.
  if (sessionToken) {
    await prisma.session.deleteMany({ where: { sessionToken: hashSessionToken(sessionToken) } });
  }

  const res = NextResponse.json({ success: true });
  res.cookies.delete(tenantSessionCookie.name);
  return res;
}

export const POST = withErrorHandling(withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler));
