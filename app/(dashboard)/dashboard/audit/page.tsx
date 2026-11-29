import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { ScrollText } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { AUDIT_ROLES } from "@/lib/audit/route-guard";
import { TENANT_AUDIT_PATH, AUDIT_EXTRA_KEYS } from "@/lib/audit/shared";
import { AuditLogClient } from "@/components/dashboard/audit/AuditLogClient";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { listQueryFor, prefetchList, toSearchParams } from "@/lib/dashboard/prefetch-list";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 12.7 (SRS 3.14.11) - tenant-visible staff audit log. tenant_owner / tenant_admin only (redirect to
// /dashboard/403 for any other role), Standard+ plan (a Startup tenant gets the locked-preview state even
// when the role qualifies). The API routes re-run the same guard independently.
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/audit"));
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let outcome: "ok" | "forbidden" | "plan_required" | "login" = "ok";
  try {
    await guardDashboardRoute(AUDIT_ROLES, tenantId, "standard", undefined, "GET", TENANT_AUDIT_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "forbidden") outcome = "forbidden";
    else if (err.type === "plan_required") outcome = "plan_required";
    else outcome = "login";
  }

  if (outcome === "forbidden") redirect("/dashboard/403");
  if (outcome === "login") redirect(dashboardLoginUrl("/dashboard/audit"));
  if (outcome === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Audit log" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Audit log" }]} className="pb-0" />
        <PlanLockedPreview
          icon={ScrollText}
          featureName="Audit log"
          requiredPlan="standard"
          description="See who did what in your store: a searchable, filterable record of staff activity for oversight and dispute resolution."
        />
      </div>
    );
  }
  const rawParams = await searchParams;
  const [timezone, initial, actors] = await Promise.all([
    getTenantTimezone(tenantId).catch(() => "UTC"),
    prefetchList("/api/dashboard/audit", listQueryFor(toSearchParams(rawParams), {}, AUDIT_EXTRA_KEYS), () => import("@/app/api/dashboard/audit/route")),
    prefetchList("/api/dashboard/audit/actors", "", () => import("@/app/api/dashboard/audit/actors/route")),
  ]);
  return <AuditLogClient timezone={timezone} initial={initial} initialActors={(actors?.body as { actors?: never[]; actions?: { value: string; label: string }[] } | undefined) ?? null} />;
}

export const metadata = { title: "Audit log | AgroSphere" };
