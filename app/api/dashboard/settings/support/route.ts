import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { SUPPORT_SETTINGS_PATH, parseSupportInput } from "@/lib/customers/shared";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";

// GET/PUT - the tenant's own support contact (SRS 3.9.1). tenant_owner / tenant_admin.
// Validation is server-authoritative (the form's inline check is only a convenience).
export async function GET(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const t = await prisma.tenant.findUnique({
    where: { id: guard.tenantId },
    select: { supportEmail: true, supportPhone: true, supportHours: true, name: true },
  });
  return NextResponse.json({ ...t }, { headers: { "Cache-Control": "no-store" } });
}

async function putHandler(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const parsed = parseSupportInput(await req.json().catch(() => null));
  if (!parsed.ok) return customerApiError(400, "validation_error", parsed.message, { field: parsed.field });
  await prisma.tenant.update({ where: { id: guard.tenantId }, data: parsed.data });
  await withTenantContext(guard.tenantId, (tx) =>
    tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.SUPPORT_CHANNEL_UPDATED,
        targetType: "Tenant",
        targetId: guard.tenantId,
        metadata: { hasPhone: !!parsed.data.supportPhone, hasHours: !!parsed.data.supportHours },
      },
    })
  );
  revalidateTag(storefrontChromeCacheTag(guard.tenantId), { expire: 0 });
  return NextResponse.json(parsed.data);
}

export const PUT = withCsrfCheck(tenantSubdomainFromRequest, putHandler);
