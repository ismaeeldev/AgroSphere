import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";

// Staff who can read and resolve storefront contact messages. Mirrors the nav (lib/dashboard-nav.ts).
export const SUPPORT_INBOX_ROLES: Role[] = ["tenant_owner", "tenant_admin", "order_manager"];

export async function guardSupportInboxRoute(
  req: NextRequest,
  path: string
): Promise<{ ok: true; tenantId: string; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(SUPPORT_INBOX_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, path);
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: (ctx.session!.user as { id: string }).id };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}
