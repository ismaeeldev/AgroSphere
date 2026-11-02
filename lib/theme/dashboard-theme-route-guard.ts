import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";

// Module 9.7 - /dashboard/settings/appearance + /api/dashboard/settings/appearance. Same owner/admin
// tier as the Module 9.6 Brand editor's core; content_manager is NOT admitted (the Dashboard's look is
// an owner/admin decision). Enforced server-side; nav hiding is cosmetic.
export const APPEARANCE_ROLES: Role[] = ["tenant_owner", "tenant_admin"];
const PATH = "/dashboard/settings";

export function canManageDashboardTheme(roles: readonly string[] | undefined): boolean {
  return !!roles && (roles.includes("tenant_owner") || roles.includes("tenant_admin"));
}

export async function guardAppearanceRoute(
  req: NextRequest
): Promise<{ ok: true; tenantId: string; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const ctx = await guardDashboardRoute(APPEARANCE_ROLES, req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, PATH);
    const user = ctx.session!.user as { id: string };
    return { ok: true, tenantId: ctx.resolvedTenantId!, userId: user.id };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return { ok: false, response: res };
    throw err;
  }
}

export async function guardAppearancePage(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(APPEARANCE_ROLES, tenantId, undefined, undefined, "GET", PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    redirect(err.type === "forbidden" ? "/dashboard/403" : "/dashboard/login");
  }
  return tenantId;
}

/** Server-side: should the Settings tabs list "Dashboard Appearance" for the current user? */
export async function currentUserCanManageDashboardTheme(): Promise<boolean> {
  const session = await auth();
  return canManageDashboardTheme(session?.user?.roles);
}
