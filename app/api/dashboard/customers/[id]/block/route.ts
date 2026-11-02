import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { CUSTOMERS_PATH } from "@/lib/customers/shared";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

const NON_CUSTOMER_ROLES: Role[] = [
  "platform_owner",
  "platform_staff",
  "tenant_owner",
  "tenant_admin",
  "order_manager",
  "finance_manager",
  "product_manager",
  "content_manager",
  "field_officer",
];

// PATCH { blocked: boolean } - block/unblock a customer on THIS tenant's storefront only
// (the flag lives on the tenant-scoped User row). tenant_owner / tenant_admin only. Staff
// accounts can never be blocked through this route.
async function handler(req: NextRequest, ...args: unknown[]) {
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const guard = await guardCustomersRoute(req, `${CUSTOMERS_PATH}/block`);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.blocked !== "boolean" || Object.keys(body).length !== 1) {
    return customerApiError(400, "validation_error", "Send exactly { blocked: true | false }.");
  }
  const blocked = body.blocked;
  const result = await withTenantContext(guard.tenantId, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id, tenantId: guard.tenantId, NOT: { roles: { hasSome: NON_CUSTOMER_ROLES } } },
      select: { id: true, name: true, isBlocked: true, blockedAt: true },
    });
    if (!user) return null;
    if (user.isBlocked === blocked) return { user, changed: false };
    const updated = await tx.user.update({
      where: { id },
      data: { isBlocked: blocked, blockedAt: blocked ? new Date() : null },
      select: { id: true, name: true, isBlocked: true, blockedAt: true },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: blocked ? AUDIT_ACTIONS.CUSTOMER_BLOCKED : AUDIT_ACTIONS.CUSTOMER_UNBLOCKED,
        targetType: "User",
        targetId: id,
        metadata: { customerName: updated.name },
      },
    });
    return { user: updated, changed: true };
  });
  if (!result) return customerApiError(404, "not_found", "Customer not found.");
  return NextResponse.json({
    id,
    isBlocked: result.user.isBlocked,
    blockedAt: result.user.blockedAt ? result.user.blockedAt.toISOString() : null,
    changed: result.changed,
  });
}

export const PATCH = withCsrfCheck(tenantSubdomainFromRequest, handler);
