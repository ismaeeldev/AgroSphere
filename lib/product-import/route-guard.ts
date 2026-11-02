import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { IMPORT_PATH, IMPORT_ROLES } from "./constants";

// Module 12.1: same role set as Module 6.4 product management (product_manager / tenant_owner /
// tenant_admin). Every plan (SRS 3.14.1), so no plan argument.
export function apiError(status: number, error: string, message: string, retryable = false, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, message, retryable, ...extra }, { status });
}

export async function guardImportRoute(
  req: NextRequest,
  path: string = IMPORT_PATH,
): Promise<{ ok: true; tenantId: string; userId: string; userName: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute([...IMPORT_ROLES] as Role[], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, path);
    const user = ctx.session!.user as { id: string; name?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: user.id, userName: user.name ?? "Staff" };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}
