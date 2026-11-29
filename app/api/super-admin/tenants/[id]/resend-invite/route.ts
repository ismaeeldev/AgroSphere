import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { guardSuperAdminRoute, type GuardContext } from "@/lib/guards";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { sendTenantInviteEmail } from "@/lib/notifications/tenant-applicant";
import { withErrorHandling } from "@/lib/with-error-handling";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";

// Recovery route for the tenant detail page's "Invite email failed to send — [Resend]" banner.
// Same guard/CSRF composition as approve/reject. Re-issues a fresh password-set token through the
// SAME path the approve route uses (sendTenantInviteEmail), and clears inviteEmailFailedAt only
// once the send has genuinely succeeded.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  // F-613: the owner's inbox must not be spammable from a hijacked session: at most 5 resends per tenant per hour.
  const rl = await limit({ prefix: "ratelimit:resend-invite", key: tenantId, limit: 5, windowSec: 60 * 60 });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many invite emails for this tenant. Try again later.") as NextResponse;

  const tenant = await withPlatformContext((tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { status: true, subdomain: true, ownerEmail: true, ownerName: true, deletedAt: true, hardDeletedAt: true },
    })
  );

  if (!tenant) {
    return NextResponse.json(
      { error: "not_found", message: "Tenant not found.", retryable: false },
      { status: 404 }
    );
  }
  // Audit B-007: a deleted (inside or past its recovery window) or purged tenant gets no invite.
  if (tenant.deletedAt || tenant.hardDeletedAt) {
    return NextResponse.json({ error: "tenant_deleted", message: "A deleted tenant cannot be sent an invite. Restore it first.", retryable: false }, { status: 409 });
  }
  // An invite only makes sense for an approved tenant — a pending/rejected tenant has no
  // tenant_owner User to issue a password-set token for.
  if (tenant.status !== "active" || !tenant.ownerEmail || !tenant.ownerName) {
    return NextResponse.json(
      { error: "tenant_not_active", message: "Invites can only be resent for an approved tenant.", retryable: false },
      { status: 409 }
    );
  }

  try {
    await sendTenantInviteEmail({
      tenantId,
      subdomain: tenant.subdomain,
      ownerEmail: tenant.ownerEmail,
      ownerName: tenant.ownerName,
    });
  } catch (err) {
    console.error(`Invite email resend failed for tenant ${tenantId}:`, err);
    try {
      await withPlatformContext((tx) =>
        tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: new Date() } })
      );
    } catch (markErr) {
      console.error(`Failed to record inviteEmailFailedAt for tenant ${tenantId}:`, markErr);
    }
    return NextResponse.json(
      { error: "email_send_failed", message: "The invite email could not be sent. Please try again.", retryable: true },
      { status: 502 }
    );
  }

  const actor = guardCtx.session?.user;
  await withPlatformContext(async (tx) => {
    await tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: null } });
    await tx.auditLog.create({
      data: {
        actorUserId: actor?.id ?? null,
        actorNameSnapshot: actor?.name ?? actor?.email ?? "platform-admin",
        tenantId: null,
        action: AUDIT_ACTIONS.TENANT_INVITE_RESENT,
        targetType: "Tenant",
        targetId: tenantId,
        metadata: { ownerEmail: tenant.ownerEmail },
      },
    });
  });
  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, handler));
