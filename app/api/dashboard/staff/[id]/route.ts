import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { STAFF_ROLES } from "@/lib/staff-roles";
import { withErrorHandling } from "@/lib/with-error-handling";

// DELETE = staff removal. One of only TWO call sites in the entire Dashboard that passes a real
// mfaContext ("dashboard-staff-removal") — per SRS 5.1.6a, a tenant_owner without MFA enrolled is
// HARD-blocked from this specific action. guardErrorToResponse already translates a thrown
// mfa_required GuardError into a 403 JSON body (an API route can't redirect() the way the
// /dashboard/account page's own guard call does) — the CLIENT reads that error and navigates the
// browser to /dashboard/account itself; see components/dashboard/staff/StaffTable client logic.
async function handler(req: NextRequest, ...args: unknown[]) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      "dashboard-staff-removal",
      req.method,
      "/dashboard/staff/remove"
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

  // A tenant_owner cannot self-remove via this route — ownership changes exclusively go through
  // the ownership-transfer flow, per this module's spec step 7.
  if (targetUserId === actor.id) {
    return NextResponse.json(
      { error: "self_action_blocked", message: "You cannot remove your own account. Transfer ownership first.", retryable: false },
      { status: 400 }
    );
  }

  const removed = await withTenantContext(tenantId, async (tx) => {
    // Only a CURRENT staff member can be removed: a storefront customer, or an already-removed
    // staff row (roles []), is not staff — removing one would otherwise decrement
    // staffSeatsUsed for a seat that was never occupied (a repeat DELETE previously did exactly
    // that, letting a tenant drift under its real staff count and exceed its seat cap).
    // Audit C-007: serialise on the target row. Without the lock two parallel DELETEs both passed the read below and BOTH decremented
    // staffSeatsUsed (seat cap under-counted), and a role PATCH could overwrite the removal. After the wait the next statement re-reads the row.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${targetUserId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const target = await tx.user.findFirst({
      where: { id: targetUserId, tenantId, roles: { hasSome: [...STAFF_ROLES] } },
    });
    if (!target) return null;
    if (target.roles.includes("tenant_owner")) return null; // the owner is never removed this way
    if (!actor.roles.includes("tenant_owner") && target.roles.includes("tenant_admin")) return "forbidden" as const;

    // Single transaction: role revocation + sessionVersion increment + AuditLog write + the ONE
    // decrement path for Tenant.staffSeatsUsed, mirroring accept-invite's one and only increment
    // path (so staffSeatsUsed always reflects exactly the count of currently-active staff rows).
    //
    // Module 6.1 final-audit fix: removal previously ONLY bumped sessionVersion — the User row
    // kept its roles, so the "removed" member stayed listed as active staff and could simply log
    // in again and get a fresh, fully-privileged session (confirmed live). Clearing roles to []
    // is what actually revokes access: the shell's guardDashboardRoute(all six staff roles) and
    // every API route's role check now reject this account. The row itself is KEPT (not
    // deleted) so FK-linked history and AuditLog attribution stay intact; actorNameSnapshot on
    // every row this user authored was captured at write time and never depends on this row.
    // Audit B-006: the read above and this write were not atomic. Six concurrent DELETEs all saw a current staff row, all returned 200 and
    // all ran the seat decrement below (seatsUsed 7 -> 1 for ONE removed member). The conditional claim makes exactly one request win; the
    // losers see roles already cleared and answer 404. Under READ COMMITTED a blocked updateMany re-evaluates its WHERE after the winner commits.
    const claimed = await tx.user.updateMany({
      where: { id: targetUserId, tenantId, roles: { hasSome: [...STAFF_ROLES] } },
      data: { roles: [], sessionVersion: { increment: 1 } },
    });
    if (claimed.count !== 1) return null;
    await tx.$executeRaw`UPDATE "Tenant" SET "staffSeatsUsed" = GREATEST("staffSeatsUsed" - 1, 0) WHERE "id" = ${tenantId}`;
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        // AuditLog.actorNameSnapshot (SRS 3.1.4a) = the ACTING staff member's name at write time.
        // The removed member's own identity is preserved in metadata below.
        actorNameSnapshot: actor.name ?? actor.email ?? "staff",
        tenantId,
        action: AUDIT_ACTIONS.STAFF_REMOVED,
        targetType: "User",
        targetId: targetUserId,
        metadata: { removedUserName: target.name, removedUserEmail: target.email, removedRoles: target.roles },
      },
    });
    return true;
  });

  if (removed === "forbidden") {
    return NextResponse.json(
      { error: "forbidden", message: "Only the store owner can remove an admin.", retryable: false },
      { status: 403 }
    );
  }
  if (!removed) {
    return NextResponse.json(
      { error: "not_found", message: "Staff member not found or cannot be removed.", retryable: false },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true });
}

export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
