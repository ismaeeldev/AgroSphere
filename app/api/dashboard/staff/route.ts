import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { STAFF_ROLES } from "@/lib/staff-roles";

// GET — list active staff + pending invitations, for /dashboard/staff's two DataTables.
export async function GET(req: NextRequest) {
  let guardCtx: GuardContext;
  try {
    guardCtx = await guardDashboardRoute(
      ["tenant_owner", "tenant_admin"],
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      "/dashboard/staff"
    );
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
  const tenantId = guardCtx.resolvedTenantId!;

  const [activeStaff, pendingInvites, tenant] = await withTenantContext(tenantId, (tx) =>
    Promise.all([
      tx.user.findMany({
        // Staff only — User also holds this tenant's storefront `customer` accounts and removed
        // staff (roles cleared to []); neither belongs in "Active Staff". Found in the 6.1 final
        // audit: every storefront customer was listed (with a Remove button) as active staff.
        where: { tenantId, roles: { hasSome: [...STAFF_ROLES] } },
        select: { id: true, name: true, email: true, roles: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      tx.staffInvite.findMany({
        where: { tenantId, acceptedAt: null, cancelledAt: null },
        select: { id: true, email: true, roles: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: "desc" },
      }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { staffSeatsUsed: true, staffSeatCap: true } }),
    ])
  );

  return NextResponse.json({ activeStaff, pendingInvites, seatsUsed: tenant?.staffSeatsUsed ?? 0, seatCap: tenant?.staffSeatCap ?? null });
}
