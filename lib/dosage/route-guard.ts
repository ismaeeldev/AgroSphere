import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { DOSAGE_BASE_PATH } from "./shared";

// Module 9.3 - /dashboard/dosage-calculator/* and /api/dashboard/dosage-calculator/* guard.
// Roles per Module 6.1's table (grouped with Products/Categories): product_manager, tenant_owner,
// tenant_admin. Finance/order/content managers are rejected SERVER-SIDE. No plan gate.
export const DOSAGE_ROLES: Role[] = ["product_manager", "tenant_owner", "tenant_admin"];

export async function guardDosageRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      DOSAGE_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      DOSAGE_BASE_PATH
    );
    return { ok: true, tenantId: ctx.resolvedTenantId! };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function dosageApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}
