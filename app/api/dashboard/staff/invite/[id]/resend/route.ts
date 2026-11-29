import { NextRequest, NextResponse } from "next/server";
import { randomBytes, createHash } from "crypto";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { withErrorHandling } from "@/lib/with-error-handling";
import { schemeFor } from "@/lib/tenant-host";

const INVITE_EXPIRY_MS = 72 * 60 * 60 * 1000;
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

// Invalidates the old token and issues a fresh 72h one, UPDATING the existing pending row — does
// not create a second, parallel pending-invitation record, per this module's spec step 5.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff/invite/resend"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session!.user;
  const tenantId = guardCtx.resolvedTenantId!;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: inviteId } = await params;

  const rawToken = randomBytes(32).toString("hex");
  const hashedToken = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + INVITE_EXPIRY_MS);

  const invite = await withTenantContext(tenantId, async (tx) => {
    const existing = await tx.staffInvite.findFirst({
      where: { id: inviteId, tenantId, acceptedAt: null, cancelledAt: null },
    });
    if (!existing) return null;
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { subdomain: true, name: true } });
    if (!tenant) return null;
    await tx.staffInvite.update({
      where: { id: existing.id },
      data: { token: hashedToken, expiresAt },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.STAFF_INVITE_RESENT,
        targetType: "StaffInvite",
        targetId: inviteId,
        metadata: {},
      },
    });
    return { email: existing.email, subdomain: tenant.subdomain, tenantName: tenant.name };
  });

  if (!invite) {
    return NextResponse.json(
      { error: "not_found", message: "This invite is no longer pending.", retryable: false },
      { status: 404 }
    );
  }

  let emailSent = true;
  try {
    // Tenant-subdomain link — see the invite route's identical fix for why NEXT_PUBLIC_APP_URL
    // (the marketing root) could never work here.
    const acceptUrl = `${schemeFor()}://${invite.subdomain}.${ROOT_DOMAIN}/dashboard/accept-invite?token=${rawToken}`;
    await sendEmailOrThrow({
      to: invite.email,
      subject: "Reminder: you've been invited to join AgroSphere",
      html: `<p>Reminder: you've been invited to join the <strong>${escapeHtml(invite.tenantName)}</strong> dashboard on AgroSphere.</p><p><a href="${acceptUrl}">Accept your invite</a> (expires in 72 hours).</p>`,
    });
  } catch (err) {
    console.error("Staff invite resend email failed:", err);
    // C-005: the refreshed invite is committed; report success with emailSent:false instead of a 500.
    emailSent = false;
  }

  return NextResponse.json(emailSent ? { success: true, emailSent: true } : { success: true, emailSent: false, message: "The invite was refreshed but the email could not be sent. Try Resend again." });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
