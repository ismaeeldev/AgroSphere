import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";

// Module 9.4 - SRS-gap-fill (the SRS 3.1.1 / 6.1 role table never lists Customer Management):
// tenant_owner / tenant_admin ONLY. Blocking a customer is an owner/admin-level trust decision;
// every scoped role is rejected SERVER-SIDE (nav already hides the section). No plan gate: list,
// detail, export, block and support settings are on every plan; only the AI Activity tab is Business.
export const CUSTOMER_ROLES: Role[] = ["tenant_owner", "tenant_admin"];

export interface CustomerRouteActor {
  id: string;
  roles: Role[];
  nameSnapshot: string;
}

export async function guardCustomersRoute(
  req: NextRequest,
  path: string
): Promise<{ ok: true; tenantId: string; actor: CustomerRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(CUSTOMER_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, path);
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null; roles: Role[] };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, roles: user.roles, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function customerApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}
