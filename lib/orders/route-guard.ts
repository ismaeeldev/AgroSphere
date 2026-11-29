import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import type { MfaContext } from "@/lib/guards/types";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "./notes";

// Module 6.5 — every /api/dashboard/orders/* route's guard call. SRS 3.1.1's role table: Orders
// belong to order_manager (+ tenant_owner/tenant_admin). product_manager and finance_manager are
// deliberately absent — including from manual order entry (the documented SRS 3.5.1d vs 3.1.1
// resolution, PROJECT-STATE.md) — and are rejected server-side here regardless of nav visibility.
export const ORDER_ROLES: Role[] = ["order_manager", "tenant_owner", "tenant_admin"];

// finance_manager may READ one order's detail (GET /orders/[id] and its page) so it can reach the refund
// action that REFUND_ROLES grants it. Every other orders route (list, transition, notes, ...) stays ORDER_ROLES.
export const ORDER_DETAIL_READ_ROLES: Role[] = [...ORDER_ROLES, "finance_manager"];

export interface OrdersRouteActor {
  id: string;
  roles: Role[];
  nameSnapshot: string;
}

export async function guardOrdersRoute(
  req: NextRequest,
  path: string,
  allowedRoles: Role[] = ORDER_ROLES,
  mfaContext?: MfaContext
): Promise<{ ok: true; tenantId: string; actor: OrdersRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      allowedRoles,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      mfaContext,
      req.method,
      path
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; roles: Role[] };
    return {
      ok: true,
      tenantId: ctx.resolvedTenantId!,
      actor: { id: user.id, roles: user.roles, nameSnapshot: actorNameSnapshotOf(user) },
    };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

// CSRF: tenant-scoped mutations must verify Origin against the TENANT subdomain (SRS 5.1.10), so
// every 6.5 mutation route passes this to withCsrfCheck rather than `null` (null means "expect the
// marketing root / platform host" — which would reject every legitimate tenant-subdomain request
// once NODE_ENV=production disables the local-dev origin bypass). The header is proxy.ts's
// untrusted hint, used only for the Origin comparison; identity comes from the guard pipeline.
export function tenantSubdomainFromRequest(req: NextRequest): string | null {
  return req.headers.get("x-tenant-subdomain");
}

export function apiError(status: number, error: string, message: string, retryable = false): NextResponse {
  return NextResponse.json({ error, message, retryable }, { status });
}
