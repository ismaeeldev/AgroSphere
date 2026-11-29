import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { actorNameSnapshotOf } from "@/lib/orders/notes";
import { DOSAGE_BASE_PATH } from "./shared";

// Module 9.3 - /dashboard/dosage-calculator/* and /api/dashboard/dosage-calculator/* guard.
// Roles per Module 6.1's table (grouped with Products/Categories): product_manager, tenant_owner,
// tenant_admin. Finance/order/content managers are rejected SERVER-SIDE. No plan gate.
export const DOSAGE_ROLES: Role[] = ["product_manager", "tenant_owner", "tenant_admin"];

export interface DosageRouteActor {
  id: string;
  nameSnapshot: string;
}

export async function guardDosageRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; actor: DosageRouteActor } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      DOSAGE_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      DOSAGE_BASE_PATH
    );
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, nameSnapshot: actorNameSnapshotOf(user) } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function dosageApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}
