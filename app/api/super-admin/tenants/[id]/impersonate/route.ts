import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { sendImpersonationNotificationEmail } from "@/lib/notifications/tenant-applicant";

const IMPERSONATION_DURATION_MS = 30 * 60 * 1000; // 30 minutes, SRS 2.2.2a — non-renewable
const MIN_REASON_LENGTH = 10;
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

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  let body: { reason?: unknown };
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < MIN_REASON_LENGTH) {
    return NextResponse.json(
      {
        error: "invalid_reason",
        message: `Reason must be at least ${MIN_REASON_LENGTH} characters.`,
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
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, subdomain: true } });
  if (!tenant) {
    return NextResponse.json({ error: "not_found", message: "Tenant not found.", retryable: false }, { status: 404 });
  }

  const startedAt = new Date();
  const expiresAt = new Date(startedAt.getTime() + IMPERSONATION_DURATION_MS);

  // Acting in a platform capacity against a Tenant/tenant_owner that has no tenant-scoped
  // session of its own to derive app.tenant_id from yet — withPlatformContext, same pattern as
  // Module 5.2's approve route, for every write except the Session row itself (below).
  const { impersonationSessionId } = await withPlatformContext(async (tx) => {
    const impersonationSession = await tx.impersonationSession.create({
      data: { adminUserId: actor.id, tenantId, reason, startedAt, expiresAt },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.IMPERSONATION_LAUNCH,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { impersonationSessionId: impersonationSession.id, reason },
      },
    });
    return { impersonationSessionId: impersonationSession.id };
  });

  // The impersonation "token" IS a Session row — userId is the ADMIN's own User.id (not a tenant
  // user), so Module 3.3's existing sessionVersion-revocation check already force-invalidates
  // this the instant the admin account is deactivated, with zero impersonation-specific code.
  // Session has no RLS (plain infra table) — a direct write via the ordinary client is correct
  // and matches every other Session-row write in this project (lib/auth/*-credentials.ts).
  const sessionToken = randomBytes(32).toString("hex");
  await prisma.session.create({
    data: {
      sessionToken,
      userId: actor.id,
      expires: expiresAt,
      sessionVersionAtCreation: await withPlatformContext((tx) =>
        tx.user.findUnique({ where: { id: actor.id }, select: { sessionVersion: true } })
      ).then((u) => u?.sessionVersion ?? 0),
      isImpersonation: true,
      impersonationSessionId,
      impersonationTenantId: tenantId,
    },
  });

  // platform_staff-only notification (SRS's explicit owner-vs-staff asymmetry — platform_owner
  // access is assumed/expected, platform_staff access is flagged to the tenant). A missing
  // tenant_owner (data-integrity edge case) or a Resend failure is logged, never blocks the
  // already-issued session — this action already succeeded.
  if (actor.roles.includes("platform_staff")) {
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
        });
      } else {
        console.error(`Impersonation launch: no tenant_owner found for tenant ${tenantId} to notify.`);
      }
    } catch (err) {
      // TODO(Module 14.2): route through Sentry once the SDK is initialized — same convention
      // Module 5.2's approve route already established for this class of non-blocking failure.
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
    redirectTo: `https://${tenant.subdomain}.${ROOT_DOMAIN}/api/impersonation-handoff?token=${sessionToken}`,
    subdomain: tenant.subdomain,
  });
}

export const POST = withCsrfCheck(null, handler);
