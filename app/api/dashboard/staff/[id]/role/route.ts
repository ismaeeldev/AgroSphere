import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { STAFF_ROLES } from "@/lib/staff-roles";

const ASSIGNABLE_ROLES = ["tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"] as const;

const roleChangeSchema = z.object({
  roles: z.array(z.enum(ASSIGNABLE_ROLES)).min(1),
});

// Role change does NOT need an mfaContext — only removal (SRS 5.1.6a's hard-gate list) does.
// Same no-third-argument call as the generic shell call.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff/role"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const actor = guardCtx.session!.user as { id: string; name?: string | null; email?: string | null; roles: import("@prisma/client").Role[] };
  const tenantId = guardCtx.resolvedTenantId!;

  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id: targetUserId } = await params;

  // A tenant_owner cannot role-change themselves via this route — ownership changes exclusively
  // go through the ownership-transfer flow, per this module's spec step 7.
  if (targetUserId === actor.id) {
    return NextResponse.json(
      { error: "self_action_blocked", message: "You cannot change your own role here. Use ownership transfer instead.", retryable: false },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = roleChangeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_input", message: "At least one valid role is required.", retryable: false },
      { status: 400 }
    );
  }
  const { roles } = parsed.data;

  const updated = await withTenantContext(tenantId, async (tx) => {
    // Only a CURRENT staff member's roles can be changed. Without the staff-role filter (the
    // original code), this route could turn a storefront `customer` — or a removed staff member
    // (roles []) — into staff by PATCHing their roles: a seat-cap bypass (no staffSeatsUsed
    // increment, accept-invite is the only increment path) and a no-consent account takeover of
    // a customer's login into the Dashboard. Found in the 6.1 final audit.
    const target = await tx.user.findFirst({
      where: { id: targetUserId, tenantId, roles: { hasSome: [...STAFF_ROLES] } },
    });
    if (!target) return null;
    // A tenant_owner's role is never changed through this route (it's always exactly
    // ["tenant_owner"], set/cleared only by the transfer-ownership flow).
    if (target.roles.includes("tenant_owner")) return null;

    await tx.user.update({
      where: { id: targetUserId },
      data: { roles, sessionVersion: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorNameSnapshot: actor.name ?? actor.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.STAFF_ROLE_CHANGED,
        targetType: "User",
        targetId: targetUserId,
        metadata: { previousRoles: target.roles, newRoles: roles },
      },
    });
    return true;
  });

  if (!updated) {
    return NextResponse.json(
      { error: "not_found", message: "Staff member not found or cannot be changed here.", retryable: false },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true });
}

export const PATCH = withCsrfCheck(tenantSubdomainFromRequest, handler);
