import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { CMS_SETTINGS_PATH } from "./shared";

// Module 9.6 - /dashboard/settings/{branding,content,pages,seo} and /api/dashboard/settings/* guard.
// SRS 3.1.1: tenant_owner, tenant_admin, content_manager. product_manager / order_manager /
// finance_manager are rejected SERVER-SIDE (the nav hiding is cosmetic). No plan gate: available on
// every plan.
export const CMS_ROLES: Role[] = ["content_manager", "tenant_owner", "tenant_admin"];

export async function guardCmsRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(
      CMS_ROLES,
      req.headers.get("x-tenant-id") ?? "",
      undefined,
      undefined,
      req.method,
      CMS_SETTINGS_PATH
    );
    const user = ctx.session!.user as { id: string };
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: user.id };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export function cmsApiError(status: number, error: string, message: string, extra: Record<string, unknown> = {}): NextResponse {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status });
}

/** Server-component gate for the settings pages; returns the tenant id. */
export async function guardCmsPage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(CMS_ROLES, tenantId, undefined, undefined, "GET", CMS_SETTINGS_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  return tenantId;
}
