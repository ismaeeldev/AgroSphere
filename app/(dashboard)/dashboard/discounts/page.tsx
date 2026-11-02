import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TicketPercent } from "lucide-react";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { DISCOUNT_ROLES, DISCOUNTS_PATH } from "@/lib/discounts/route-guard";
import { DiscountsListClient } from "@/components/dashboard/discounts/DiscountsListClient";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 6.6 (SRS 3.5.4) — HARD plan-gated page: guardDashboardRoute(roles, tenantId, "standard")
// per Module 3.3's PLAN_GATED_ROUTES table (/dashboard/discounts -> Standard). Contrast with
// /dashboard/finance, which is deliberately role-only at the route level (see that page's comment).
//   - wrong role (finance_manager/product_manager/content_manager) -> /dashboard/403
//   - Startup tenant                                                -> locked-preview EmptyState
// The API routes under /api/dashboard/discounts re-run the same guard independently.
export default async function DiscountsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let outcome: "ok" | "forbidden" | "plan_required" | "login" = "ok";
  try {
    await guardDashboardRoute(DISCOUNT_ROLES, tenantId, "standard", undefined, "GET", DISCOUNTS_PATH);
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
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Discounts &amp; Coupons</h1>
        <PlanLockedPreview
          icon={TicketPercent}
          featureName="Discounts & Coupons"
          requiredPlan="standard"
          description="Create codes like HARVEST10 with usage limits, minimum order values and start/expiry dates, scoped to your whole store or specific products and categories."
        />
      </div>
    );
  }

  return <DiscountsListClient />;
}
