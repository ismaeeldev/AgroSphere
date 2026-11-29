import { NextRequest, NextResponse } from "next/server";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { STAFF_ROLES } from "@/lib/staff-roles";
import { getTenantAnnouncements } from "@/lib/platform-settings/announcements";
import { prisma } from "@/lib/prisma";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.3 - tenant-facing read path for the shared banner slot (tenant-scoped: the tenant comes from the guarded session, never the client).
async function GETImpl(req: NextRequest) {
  try {
    const ctx = await guardDashboardRoute([...STAFF_ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/announcements");
    const tenantId = ctx.resolvedTenantId!;
    const userId = ctx.session!.user.id!;
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    return NextResponse.json({ announcements: await getTenantAnnouncements(tenantId, userId, t?.plan ?? null) });
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res;
    return NextResponse.json({ error: "unavailable", message: "Could not load announcements.", retryable: true }, { status: 503 });
  }
}

export const GET = withErrorHandling(GETImpl);
