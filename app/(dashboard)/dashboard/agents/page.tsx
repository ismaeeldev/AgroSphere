import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { UserRoundSearch } from "lucide-react";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { AGENT_ROLES } from "@/lib/agents/route-guard";
import { AGENTS_PATH } from "@/lib/agents/shared";
import { AgentsListClient } from "@/components/dashboard/agents/AgentsListClient";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 9.1 (SRS 3.6) — Field Officers. HARD plan-gated (Standard minimum, Module 3.3's
// PLAN_GATED_ROUTES "/dashboard/agents" row), same shape as /dashboard/discounts:
//   wrong role (finance_manager / order_manager / content_manager) -> /dashboard/403
//   Startup tenant                                                  -> locked-preview EmptyState
// The API routes under /api/dashboard/agents re-run the same guard independently.
export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let outcome: "ok" | "forbidden" | "plan_required" | "login" = "ok";
  try {
    await guardDashboardRoute(AGENT_ROLES, tenantId, "standard", undefined, "GET", AGENTS_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    if (err.type === "forbidden") outcome = "forbidden";
    else if (err.type === "plan_required") outcome = "plan_required";
    else outcome = "login";
  }

  if (outcome === "forbidden") redirect("/dashboard/403");
  if (outcome === "login") redirect("/dashboard/login");
  if (outcome === "plan_required") {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Field Officers</h1>
        <PlanLockedPreview
          icon={UserRoundSearch}
          featureName="Field Officers"
          requiredPlan="standard"
          description="List the agricultural consultants your farmers can find on your storefront's Nearby Help map, with your own verified badge for each."
        />
      </div>
    );
  }

  const { add } = await searchParams;
  return <AgentsListClient autoOpenAdd={add === "1"} />;
}
