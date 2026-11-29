import { PageHeader } from "@/components/dashboard/PageHeader";
import { headers } from "next/headers";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { UserRoundSearch } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { AGENT_ROLES } from "@/lib/agents/route-guard";
import { AGENTS_PATH } from "@/lib/agents/shared";
import { AgentsListClient } from "@/components/dashboard/agents/AgentsListClient";
import { prefetchList } from "@/lib/dashboard/prefetch-list";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 9.1 (SRS 3.6) — Field Officers. HARD plan-gated (Standard minimum, Module 3.3's
// PLAN_GATED_ROUTES "/dashboard/agents" row), same shape as /dashboard/discounts:
//   wrong role (finance_manager / order_manager / content_manager) -> /dashboard/403
//   Startup tenant                                                  -> locked-preview EmptyState
// The API routes under /api/dashboard/agents re-run the same guard independently.
export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ add?: string; edit?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let planRequired = false;
  try {
    await guardDashboardRoute(AGENT_ROLES, tenantId, "standard", undefined, "GET", AGENTS_PATH);
  } catch (err) {
    if (err instanceof GuardError && err.type === "plan_required") planRequired = true;
    else return redirectForGuardError(err);
  }

  if (planRequired) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Field Officers" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Field Officers" }]} />
        <PlanLockedPreview
          icon={UserRoundSearch}
          featureName="Field Officers"
          requiredPlan="standard"
          description="List the agricultural consultants your farmers can find on your storefront's Nearby Help map, with your own verified badge for each."
        />
      </div>
    );
  }

  const { add, edit } = await searchParams;
  const initial = await prefetchList("/api/dashboard/agents", "", () => import("@/app/api/dashboard/agents/route"));
  return <AgentsListClient initial={initial} autoOpenAdd={add === "1"} autoEditId={typeof edit === "string" && edit ? edit : null} />;
}

export const metadata = { title: "Agents | AgroSphere" };
