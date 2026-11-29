import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff/invite/cancel"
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

  // Cancelling a pending invite NEVER touches Tenant.staffSeatsUsed — the seat was never counted
  // for a pending invite in the first place, per SRS 3.1.2a. This update is itself the atomic
  // race-closing step: only a still-pending row (acceptedAt/cancelledAt both null) is affected.
  const updated = await withTenantContext(tenantId, async (tx) => {
    const result = await tx.staffInvite.updateMany({
      where: { id: inviteId, tenantId, acceptedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    if (result.count === 1) {
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          actorNameSnapshot: actor.name ?? actor.email ?? "staff",
          tenantId,
          action: AUDIT_ACTIONS.STAFF_INVITE_CANCELLED,
          targetType: "StaffInvite",
          targetId: inviteId,
          metadata: {},
        },
      });
    }
    return result.count;
  });

  if (updated !== 1) {
    return NextResponse.json(
      { error: "not_found", message: "This invite is no longer pending.", retryable: false },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
