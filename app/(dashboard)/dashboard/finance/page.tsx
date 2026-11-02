import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/tenant-auth";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { requirePlan } from "@/lib/guards/require-plan";
import { FINANCE_PATH, FINANCE_ROLES, STRIPE_EXPRESS_DASHBOARD_URL } from "@/lib/finance/route-guard";
import { getDisputes, getFinanceOverview, getPayoutStatus, getPayouts } from "@/lib/finance/queries";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FinanceOverviewClient } from "@/components/dashboard/finance/FinanceOverviewClient";
import { DisputeLog } from "@/components/dashboard/finance/DisputeLog";
import { PayoutReconciliation } from "@/components/dashboard/finance/PayoutReconciliation";

// ============================================================================================
// Module 6.6 (SRS 3.5.3) — /dashboard/finance. READ THIS BEFORE CHANGING THE GUARD.
//
// This is the ONE page in Module 6 that uses a DIFFERENT guard pattern from every other
// plan-gated page:
//   - /dashboard/discounts HARD-blocks below Standard by passing minimumPlan to the composed,
//     THROWING guardDashboardRoute (GuardError "plan_required" -> locked preview).
//   - THIS page must NOT do that: the basic Finance view (revenue, order count, AOV, payout
//     status) is universal — every plan, including Startup, gets visibility into its own money.
//     So the ROUTE-LEVEL guard below is ROLE-ONLY: guardDashboardRoute(FINANCE_ROLES, tenantId)
//     with NO minimumPlan argument, admitting every plan tier into the page.
//   - The Standard+ tooling (Top-Selling Products, Dispute/Chargeback log, Payout Reconciliation)
//     is then branched IN-PAGE with Module 3.3's low-level requirePlan(tenantId, "standard"), which
//     returns a BOOLEAN rather than throwing — exactly 3.3's documented reason for keeping that
//     form ("a locked-preview page render genuinely needs that boolean directly"). false -> the
//     upsell Card (a clean upsell, deliberately NOT a disabled/greyed preview of the tooling).
// The /api/dashboard/finance/overview route mirrors this split, so Startup tenants can't pull the
// Standard+ data through the API either.
// ============================================================================================
export default async function FinancePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/dashboard/login");
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let outcome: "ok" | "forbidden" | "login" = "ok";
  try {
    // Role-only — NO minimumPlan (see the comment block above).
    await guardDashboardRoute(FINANCE_ROLES, tenantId, undefined, undefined, "GET", FINANCE_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    outcome = err.type === "forbidden" ? "forbidden" : "login";
  }
  if (outcome === "forbidden") redirect("/dashboard/403");
  if (outcome === "login") redirect("/dashboard/login");

  const isStandardPlus = await requirePlan(tenantId, "standard");

  const [overview, payoutStatus] = await Promise.all([
    getFinanceOverview(tenantId, "30d", { includeTopProducts: isStandardPlus }),
    getPayoutStatus(tenantId),
  ]);
  const [disputes, payouts] = isStandardPlus ? await Promise.all([getDisputes(tenantId), getPayouts(tenantId)]) : [[], []];
  // eslint-disable-next-line react-hooks/purity -- server component: one render-time clock read for the dispute countdowns
  const now = Date.now();

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <FinanceOverviewClient
        initial={overview}
        payoutStatus={payoutStatus}
        stripeDashboardUrl={STRIPE_EXPRESS_DASHBOARD_URL}
        isStandardPlus={isStandardPlus}
      />

      {isStandardPlus ? (
        <>
          <DisputeLog disputes={disputes} currency={overview.currency} now={now} />
          <PayoutReconciliation payouts={payouts} />
        </>
      ) : (
        <Card className="border-0 bg-secondary/5 ring-secondary/20">
          <CardHeader>
            <CardTitle className="text-base">Need more than the basics?</CardTitle>
            <CardDescription>
              Upgrade to Standard to unlock refund initiation, dispute tracking, and payout reconciliation — plus a
              top-selling products breakdown.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              render={<Link href="/dashboard/billing" />}
              nativeButton={false}
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Compare plans
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
