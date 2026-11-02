import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";

// GET/PATCH /api/dashboard/settings/low-stock-digest - Module 12.2 (Tenant.lowStockEmailDigestEnabled).
// tenant_owner / tenant_admin only (same as the other tenant settings).
const ROLES = ["tenant_owner", "tenant_admin"] as const;

async function guard(req: NextRequest): Promise<{ tenantId: string; response?: undefined } | { response: NextResponse; tenantId?: undefined }> {
  try {
    const ctx = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/settings/support");
    return { tenantId: ctx.resolvedTenantId! };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { response: res };
    throw err;
  }
}

export async function GET(req: NextRequest) {
  const g = await guard(req);
  if (g.response) return g.response;
  const t = await withTenantContext(g.tenantId, (tx) => tx.tenant.findUnique({ where: { id: g.tenantId! }, select: { lowStockEmailDigestEnabled: true } }));
  return NextResponse.json({ enabled: t?.lowStockEmailDigestEnabled ?? false });
}

async function patchHandler(req: NextRequest) {
  const g = await guard(req);
  if (g.response) return g.response;
  const body = await req.json().catch(() => null);
  if (!body || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "validation_error", message: "enabled must be true or false.", retryable: false }, { status: 400 });
  }
  await withTenantContext(g.tenantId, (tx) => tx.tenant.update({ where: { id: g.tenantId }, data: { lowStockEmailDigestEnabled: body.enabled } }));
  return NextResponse.json({ enabled: body.enabled });
}

export const PATCH = withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), patchHandler);
