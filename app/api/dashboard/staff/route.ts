import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { STAFF_ROLES } from "@/lib/staff-roles";
import { pageMeta, parseListParams, likeLiteral } from "@/lib/dashboard-list-params";
import { withErrorHandling } from "@/lib/with-error-handling";

const STAFF_SORTS = ["name", "email", "createdAt"] as const;

// GET — list active staff + pending invitations, for /dashboard/staff's two DataTables.
// Optional numbered pages for ACTIVE staff: ?page=&pageSize=&q=&sort=name|email|createdAt&dir=asc|desc (pageSize
// capped at 100; q matches name or email). Without page/pageSize the legacy full response is unchanged; with them it
// also carries { page, pageSize, total, pageCount } and pending invitations are capped at 100.
async function GETImpl(req: NextRequest) {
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
  const lp = parseListParams(req.nextUrl.searchParams, { sorts: STAFF_SORTS, defaultSort: "createdAt", defaultDir: "asc" });

  // Staff only — User also holds this tenant's storefront `customer` accounts and removed
  // staff (roles cleared to []); neither belongs in "Active Staff". Found in the 6.1 final
  // audit: every storefront customer was listed (with a Remove button) as active staff.
  const staffWhere: Prisma.UserWhereInput = {
    tenantId,
    roles: { hasSome: [...STAFF_ROLES] },
    ...(lp.paginated && lp.q ? { OR: [{ name: { contains: likeLiteral(lp.q), mode: "insensitive" } }, { email: { contains: likeLiteral(lp.q), mode: "insensitive" } }] } : {}),
  };
  const staffSelect = { id: true, name: true, email: true, roles: true, createdAt: true } as const;
  const dir = lp.dir;
  const staffOrder: Prisma.UserOrderByWithRelationInput[] = [{ [lp.sort ?? "createdAt"]: dir } as Prisma.UserOrderByWithRelationInput, { id: "asc" }];

  const { activeStaff, pendingInvites, tenant, meta } = await withTenantContext(tenantId, async (tx) => {
    const total = lp.paginated ? await tx.user.count({ where: staffWhere }) : 0;
    const meta = lp.paginated ? pageMeta(total, lp.page, lp.pageSize) : null;
    const [activeStaff, pendingInvites, tenant] = await Promise.all([
      lp.paginated && meta
        ? tx.user.findMany({ where: staffWhere, select: staffSelect, orderBy: staffOrder, skip: (meta.page - 1) * meta.pageSize, take: meta.pageSize })
        : tx.user.findMany({ where: staffWhere, select: staffSelect, orderBy: { createdAt: "asc" } }),
      tx.staffInvite.findMany({
        where: { tenantId, acceptedAt: null, cancelledAt: null },
        select: { id: true, email: true, roles: true, createdAt: true, expiresAt: true },
        orderBy: { createdAt: "desc" },
        ...(lp.paginated ? { take: 100 } : {}),
      }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { staffSeatsUsed: true, staffSeatCap: true } }),
    ]);
    return { activeStaff, pendingInvites, tenant, meta };
  });

  return NextResponse.json({ activeStaff, pendingInvites, seatsUsed: tenant?.staffSeatsUsed ?? 0, seatCap: tenant?.staffSeatCap ?? null, ...(meta ?? {}) });
}

export const GET = withErrorHandling(GETImpl);
