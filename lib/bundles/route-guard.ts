import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { BundleRuleError } from "./server";

// Module 12.3 - /dashboard/bundles + /api/dashboard/bundles/* guard. Roles per the SRS route map;
// Standard+ via guardDashboardRoute's minimumPlan (HARD block -> 403 plan_upgrade_required).
export const BUNDLE_ROLES: Role[] = ["tenant_owner", "tenant_admin", "product_manager"];
export const BUNDLES_PATH = "/dashboard/bundles";

export async function guardBundlesRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; actor: { id: string; name: string } } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(BUNDLE_ROLES, req.headers.get("x-tenant-id") ?? "", "standard", undefined, req.method, BUNDLES_PATH);
    const user = ctx.session!.user as { id: string; name?: string | null; email?: string | null };
    return { ok: true, tenantId: ctx.resolvedTenantId!, actor: { id: user.id, name: user.name ?? user.email ?? "staff" } };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function bundleApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

export function ruleErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof BundleRuleError)) return null;
  const status = err.code === "not_found" ? 404 : err.code === "limit_reached" ? 403 : err.code === "duplicate_name" ? 409 : 400;
  return bundleApiError(status, err.code === "limit_reached" ? "bundle_limit_reached" : err.code, err.message, err.field ? { field: err.field } : {});
}
