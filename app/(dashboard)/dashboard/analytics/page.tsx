import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { BarChart3 } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { resolveAnalyticsAccess } from "@/lib/analytics/access";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { AnalyticsTabs } from "@/components/dashboard/analytics/AnalyticsClient";
import { ClvReport, CohortReport, FunnelReport, ReportSkeleton, TrendReport } from "@/components/dashboard/analytics/Reports";

// Module 12.6 (SRS 3.13.1) - Advanced Analytics. BUSINESS plan only (not Standard+), tenant_owner /
// tenant_admin only (SRS 3.15). Same guard shape as the diagnosis pages; every query is withTenantContext-scoped.
export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/analytics"));
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  const access = await resolveAnalyticsAccess(tenantId);
  if (access === "forbidden") redirect("/dashboard/403");
  if (access === "login") redirect(dashboardLoginUrl("/dashboard/analytics"));
  if (access === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Advanced analytics" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Analytics" }]} />
        <PlanLockedPreview
          icon={BarChart3}
          featureName="Advanced analytics"
          requiredPlan="business"
          description="Cohort retention, customer lifetime value, product trends and the diagnosis-to-purchase funnel."
        />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 max-w-6xl flex-col gap-6">
      <PageHeader title="Advanced analytics" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Analytics" }]} description="Deeper reports on customers, products and AI diagnosis. Months follow your store time zone." />
      <AnalyticsTabs
        cohort={<Suspense fallback={<ReportSkeleton />}><CohortReport tenantId={tenantId} /></Suspense>}
        clv={<Suspense fallback={<ReportSkeleton />}><ClvReport tenantId={tenantId} /></Suspense>}
        trend={<Suspense fallback={<ReportSkeleton />}><TrendReport tenantId={tenantId} /></Suspense>}
        funnel={<Suspense fallback={<ReportSkeleton />}><FunnelReport tenantId={tenantId} /></Suspense>}
      />
    </div>
  );
}

export const metadata = { title: "Analytics | AgroSphere" };
