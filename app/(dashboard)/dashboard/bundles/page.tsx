import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dashboardLoginUrl } from "@/lib/dashboard-login-redirect";
import { Boxes } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { BUNDLE_ROLES, BUNDLES_PATH } from "@/lib/bundles/route-guard";
import { BundlesListClient } from "@/components/dashboard/bundles/BundlesListClient";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 12.3 - Standard+ HARD plan gate, same convention as /dashboard/discounts.
export default async function BundlesPage() {
  const session = await auth();
  if (!session?.user?.id) redirect(dashboardLoginUrl("/dashboard/bundles"));
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(BUNDLE_ROLES, tenantId, "standard", undefined, "GET", BUNDLES_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "forbidden") redirect("/dashboard/403");
    if (err.type !== "plan_required") redirect(dashboardLoginUrl("/dashboard/bundles"));
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Bundles" description="Kits of two or more products sold together at their own price." />
        <PlanLockedPreview icon={Boxes} featureName="Product Bundles" requiredPlan="standard" description="Group products into kits with their own price. Stock for every product in the kit is tracked together." />
      </div>
    );
  }
  return <BundlesListClient />;
}

export const metadata = { title: "Bundles | AgroSphere" };
