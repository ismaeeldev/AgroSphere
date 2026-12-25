import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { withTenantContext } from "@/lib/auth-db";
import { getFeatureFlag } from "@/lib/billing/feature-flags";
import { EDITOR_ROLES } from "@/lib/cms/editor-token";
import { CMS_SETTINGS_PATH } from "@/lib/cms/shared";
import { loginRedirectTarget } from "@/lib/dashboard-page-redirect";
import { decideEditorAccess, liveEditorKillSwitchOn } from "./access";

// Module 17.2 (17.17 section 1): the editor lives in its OWN route group, so it does NOT inherit the dashboard layout's guard. The layout of
// app/(editor)/dashboard/editor repeats the dashboard auth + role guard through this one function (no x-pathname exemption anywhere).
export interface EditorAccess {
  tenantId: string;
  userId: string;
  userName: string;
  roles: string[];
  readOnly: boolean;
  brandName: string;
  canPublishGlobal: boolean;
}

const LOGIN = "/dashboard/login";

export const requireEditorAccess = cache(async (): Promise<EditorAccess> => {
  const h = await headers();
  const tenantId = h.get("x-tenant-id");
  if (!tenantId) notFound(); // the dashboard only exists on a tenant host (same rule as the dashboard layout)
  const pathname = h.get("x-pathname") ?? "/dashboard/editor";
  const session = await auth();
  const roles = (session?.user?.roles ?? []) as string[];

  // The real guard pipeline (tenant match, suspended / deleted tenant, role) - identical to every CMS page.
  try {
    if (!session?.user?.id) throw new GuardError("unauthenticated", "Not signed in.");
    await guardDashboardRoute([...EDITOR_ROLES], tenantId, undefined, undefined, "GET", CMS_SETTINGS_PATH);
  } catch (err) {
    if (err instanceof GuardError) {
      if (err.type === "tenant_suspended" || err.type === "tenant_deleted") redirect("/tenant-suspended");
      if (err.type === "forbidden") redirect("/dashboard/403");
      redirect(loginRedirectTarget(pathname) || LOGIN);
    }
    throw err;
  }

  const info = await withTenantContext(tenantId, (tx) =>
    tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, name: true, liveEditorDisabled: true } })
  );
  const flag = info ? await getFeatureFlag(info.plan, "live_editor").catch(() => null) : null;
  const decision = decideEditorAccess({
    hasSession: true,
    tenantMatches: session!.user.tenantId === tenantId || Boolean(session!.user.isImpersonation),
    roles,
    env: process.env,
    tenantDisabled: info?.liveEditorDisabled,
    flagEnabled: flag?.enabled ?? null,
  });
  if (decision === "not_found") notFound();
  if (decision === "forbidden") redirect("/dashboard/403");
  if (decision === "unauthenticated") redirect(loginRedirectTarget(pathname) || LOGIN);

  return {
    tenantId,
    userId: session!.user.id!,
    userName: session!.user.name ?? "",
    roles,
    readOnly: Boolean(session!.user.isImpersonation),
    brandName: info?.name?.trim() || "AgroSphere",
    canPublishGlobal: roles.includes("tenant_owner") || roles.includes("tenant_admin"),
  };
});

/** The Settings -> Page content entry button: shown only when the editor is on for this tenant (env switch, Tenant.liveEditorDisabled, tier flag). The caller already passed guardCmsPage (owner / admin / content_manager). */
export async function liveEditorAvailableForTenant(tenantId: string): Promise<boolean> {
  if (liveEditorKillSwitchOn()) return false;
  try {
    const info = await withTenantContext(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, liveEditorDisabled: true } }));
    if (!info || info.liveEditorDisabled) return false;
    const flag = await getFeatureFlag(info.plan, "live_editor").catch(() => null);
    return flag?.enabled !== false;
  } catch {
    return false;
  }
}
