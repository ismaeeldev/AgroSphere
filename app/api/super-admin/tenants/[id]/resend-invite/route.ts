import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withPlatformContext } from "@/lib/auth-db";
import { sendTenantInviteEmail } from "@/lib/notifications/tenant-applicant";

// Recovery route for the tenant detail page's "Invite email failed to send — [Resend]" banner.
// Same guard/CSRF composition as approve/reject. Re-issues a fresh password-set token through the
// SAME path the approve route uses (sendTenantInviteEmail), and clears inviteEmailFailedAt only
// once the send has genuinely succeeded.
async function handler(req: NextRequest, ...args: unknown[]) {
  try {
    await guardSuperAdminRoute(["platform_owner", "platform_staff"]);
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: tenantId } = await params;

  const tenant = await withPlatformContext((tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { status: true, subdomain: true, ownerEmail: true, ownerName: true },
    })
  );

  if (!tenant) {
    return NextResponse.json(
      { error: "not_found", message: "Tenant not found.", retryable: false },
      { status: 404 }
    );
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
    await withPlatformContext((tx) =>
      tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: new Date() } })
    );
    return NextResponse.json(
      { error: "email_send_failed", message: "The invite email could not be sent. Please try again.", retryable: true },
      { status: 502 }
    );
  }

  await withPlatformContext((tx) =>
    tx.tenant.update({ where: { id: tenantId }, data: { inviteEmailFailedAt: null } })
  );
  return NextResponse.json({ success: true });
}

export const POST = withCsrfCheck(null, handler);
