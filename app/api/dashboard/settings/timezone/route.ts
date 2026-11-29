import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { SUPPORT_SETTINGS_PATH } from "@/lib/customers/shared";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { isValidTimeZone, normalizeTimeZone } from "@/lib/tz";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET/PUT /api/dashboard/settings/timezone - Tenant.timezone (IANA name). Finance buckets, dashboard
// windows and order date filters use it. tenant_owner / tenant_admin only (same gate as support settings).
async function GETImpl(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const t = await withTenantContext(guard.tenantId, (tx) => tx.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } }));
  return NextResponse.json({ timezone: normalizeTimeZone(t?.timezone) }, { headers: { "Cache-Control": "no-store" } });
}

async function putHandler(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const body = (await req.json().catch(() => null)) as { timezone?: unknown } | null;
  const tz = typeof body?.timezone === "string" ? body.timezone.trim() : "";
  if (!isValidTimeZone(tz)) {
    return customerApiError(400, "validation_error", "Choose a valid timezone, for example Asia/Karachi or America/New_York.", { field: "timezone" });
  }
  await withTenantContext(guard.tenantId, async (tx) => {
    const before = await tx.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } });
    await tx.tenant.update({ where: { id: guard.tenantId }, data: { timezone: tz } });
    await tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.TENANT_TIMEZONE_UPDATED,
        targetType: "Tenant",
        targetId: guard.tenantId,
        metadata: { from: before?.timezone ?? null, to: tz },
      },
    });
  });
  return NextResponse.json({ timezone: tz });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));
export const GET = withErrorHandling(GETImpl);
