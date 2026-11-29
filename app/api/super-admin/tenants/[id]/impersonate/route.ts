import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { hashSessionToken } from "@/lib/auth/session-token";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { sendImpersonationNotificationEmail } from "@/lib/notifications/tenant-applicant";
import { withErrorHandling } from "@/lib/with-error-handling";
import { reportError } from "@/lib/error-reporting";

const IMPERSONATION_DURATION_MS = 30 * 60 * 1000; // 30 minutes, SRS 2.2.2a — non-renewable
const MIN_REASON_LENGTH = 10;
const MAX_REASON_LENGTH = 2000; // stored verbatim (audit view shows it untruncated) and echoed in the owner's email: bound it
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actorUser = guardCtx.session?.user;
  if (!actorUser?.id) {
    return NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 });
  }
  const actor = { ...actorUser, id: actorUser.id };
  const stepUp = enforceStepUp(req, actor.id); // RX5: starting an impersonation needs a fresh MFA step-up
  if (stepUp) return stepUp;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  let body: { reason?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    return NextResponse.json(
      {
        error: "invalid_reason",
        message: `Reason must be between ${MIN_REASON_LENGTH} and ${MAX_REASON_LENGTH} characters.`,
        retryable: false,
      },
      { status: 400 }
    );
  }

  // Tenant has no RLS policy (root identity table, Module 2.6) — a plain read confirms the
  // target exists before issuing anything against it. No status check here: SRS 2.2.2a places no
  // restriction on WHICH tenant lifecycle states may be impersonated (a suspended tenant may
  // still be impersonated — see the suspended-tenant edge case this sub-module documents — and
  // impersonating a pending/rejected tenant, while an unusual real-world case, isn't the kind of
  // thing this route needs to defend against; the review/edit routes already gate what actually
  // matters for those states).
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, subdomain: true, name: true, hardDeletedAt: true, status: true, deletedAt: true } });
  // A hard-deleted (purged) tenant has no data left to look at: same 404 as an unknown id, and no session is issued.
  if (!tenant || tenant.hardDeletedAt) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }

  // F-615: a pending or rejected application is not a store yet (no owner, no data) and a soft-deleted store is inside its recovery window: restore it first.
  // Suspended stores stay impersonable (support needs them).
  if (tenant.status === "pending" || tenant.status === "rejected" || tenant.deletedAt) {
    return NextResponse.json({ error: "tenant_not_impersonable", message: tenant.deletedAt ? "A deleted store cannot be impersonated. Restore it first." : "An application that is not approved has no store to impersonate.", retryable: false }, { status: 409 });
  }

  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + IMPERSONATION_DURATION_MS);

  // SA-A-09 (atomic launch): the ImpersonationSession row, the Session row that carries the token and the audit entry are ONE transaction.
  // Previously the audit row + ImpersonationSession committed first and the Session was created afterwards, so a failure in between left an
  // audit entry (and an open ImpersonationSession) for an impersonation that never had a usable session. Session has no RLS, so the same
  // transaction client writes it. Any impersonation this admin still has open is closed first (one live impersonation per admin: no
  // nesting or fan-out of read-only windows; back-to-back relaunch is still allowed, SRS 2.2.2a).
  const sessionToken = randomBytes(32).toString("hex");
  await withPlatformContext(async (tx) => {
    const admin = await tx.user.findUnique({ where: { id: actor.id }, select: { sessionVersion: true } });
    if (!admin) throw new Error("impersonation launch: actor user not found");
    const open = await tx.impersonationSession.findMany({ where: { adminUserId: actor.id, endedAt: null, expiresAt: { gt: startedAt } }, select: { id: true } });
    if (open.length) {
      await tx.impersonationSession.updateMany({ where: { id: { in: open.map((o) => o.id) } }, data: { endedAt: startedAt } });
      await tx.session.deleteMany({ where: { userId: actor.id, isImpersonation: true } });
    }
    const impersonationSession = await tx.impersonationSession.create({
      data: { adminUserId: actor.id, tenantId, reason, startedAt, expiresAt },
    });
    await tx.session.create({
      data: {
        sessionToken: hashSessionToken(sessionToken), // raw token only travels in the handoff URL; the row stores its HMAC (M-3)
        userId: actor.id,
        expires: expiresAt,
        sessionVersionAtCreation: admin.sessionVersion,
        isImpersonation: true,
        impersonationSessionId: impersonationSession.id,
        impersonationTenantId: tenantId,
      },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.IMPERSONATION_LAUNCH,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { impersonationSessionId: impersonationSession.id, reason, closedPreviousSessions: open.length },
      },
    });
  });

  // F-614: EVERY impersonation (owner or staff) is announced to the tenant owner: the tenant is the controller of its farmers' data and must learn
  // of any access. A missing tenant_owner (data-integrity edge case) or a Resend failure is logged, never blocks the already-issued session.
  {
    try {
      const owner = await withTenantContext(tenantId, (tx) =>
        tx.user.findFirst({ where: { tenantId, roles: { has: "tenant_owner" } }, select: { name: true, email: true } })
      );
      if (owner) {
        await sendImpersonationNotificationEmail({
          ownerEmail: owner.email,
          ownerName: owner.name,
          staffName: actor.name ?? actor.email ?? "An AgroSphere team member",
          reason,
          startedAt,
          tenantName: tenant.name,
        });
      } else {
        console.error(`Impersonation launch: no tenant_owner found for tenant ${tenantId} to notify.`);
      }
    } catch (err) {
      reportError(err, { route: "super-admin/tenants/impersonate", tenantId, source: "server" });
      console.error(`Impersonation notification email failed for tenant ${tenantId}:`, err);
    }
  }

  // Set-Cookie on THIS response would land on the admin host (admin.{ROOT_DOMAIN}), which is
  // useless on the tenant's subdomain — cookies are host-scoped and this route deliberately sets
  // no shared `domain` (SRS 5.1.4). The admin's browser must instead be sent to the target
  // tenant's own host carrying the raw token as a one-time query param, where
  // app/api/impersonation-handoff/route.ts verifies it and sets the cookie on THAT host before
  // redirecting to /dashboard with the token stripped from the URL. Do not set a cookie here.
  return NextResponse.json({
    success: true,
    // http in local dev (localhost has no TLS), https everywhere else - same convention as the rest of the app.
    redirectTo: `${process.env.NODE_ENV === "production" ? "https" : "http"}://${tenant.subdomain}.${ROOT_DOMAIN}/api/impersonation-handoff?token=${sessionToken}`,
    subdomain: tenant.subdomain,
  });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
