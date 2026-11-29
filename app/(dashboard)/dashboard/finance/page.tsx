import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { requirePlan } from "@/lib/guards/require-plan";
import { FINANCE_PATH, FINANCE_ROLES, STRIPE_EXPRESS_DASHBOARD_URL } from "@/lib/finance/route-guard";
import { getDisputes, getFinanceOverview, getPayoutStatus, getPayouts, parseFinanceRange } from "@/lib/finance/queries";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FeeChangeNotice } from "@/components/dashboard/payments/FeeChangeNotice";
import { FinanceOverviewClient } from "@/components/dashboard/finance/FinanceOverviewClient";
import { DisputeLog } from "@/components/dashboard/finance/DisputeLog";
import { PayoutReconciliation } from "@/components/dashboard/finance/PayoutReconciliation";
import { SkeletonFrame } from "@/components/dashboard/skeletons";
import { ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

// Standard+ panels stream in on their own (own Suspense + skeleton) so the overview paints without waiting on
// the disputes / payouts queries. Same data, same props as before.
async function DisputesPanel({ tenantId, currency, timeZone }: { tenantId: string; currency: string; timeZone: string }) {
  const disputes = await getDisputes(tenantId);
  // eslint-disable-next-line react-hooks/purity -- server component: one render-time clock read for the dispute countdowns
  const now = Date.now();
  return <DisputeLog disputes={disputes} currency={currency} now={now} timeZone={timeZone} />;
}
async function PayoutsPanel({ tenantId, timeZone }: { tenantId: string; timeZone: string }) {
  const payouts = await getPayouts(tenantId);
  return <PayoutReconciliation payouts={payouts} timeZone={timeZone} />;
}
function PanelSkeleton({ label, cols }: { label: string; cols: number }) {
  return (
    <SkeletonFrame label={label} className="gap-3">
      <ShimmeringSkeleton className="h-6 w-44" />
      <TableSkeleton rows={4} cols={cols} />
    </SkeletonFrame>
  );
}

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
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const initialRange = parseFinanceRange((await searchParams).range);
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";

  let outcome: "ok" | "forbidden" | "login" = "ok";
  let guardErr: unknown = null;
  try {
    // Role-only — NO minimumPlan (see the comment block above).
    await guardDashboardRoute(FINANCE_ROLES, tenantId, undefined, undefined, "GET", FINANCE_PATH);
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    outcome = err.type === "forbidden" ? "forbidden" : "login";
    guardErr = err;
  }
  if (outcome === "forbidden") redirect("/dashboard/403");
  if (outcome === "login") return redirectForGuardError(guardErr);

  const isStandardPlus = await requirePlan(tenantId, "standard");
  const timeZone = await getTenantTimezone(tenantId);

  const [overview, payoutStatus] = await Promise.all([
    getFinanceOverview(tenantId, initialRange, { includeTopProducts: isStandardPlus }),
    getPayoutStatus(tenantId),
  ]);

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <FinanceOverviewClient
        initial={overview}
        payoutStatus={payoutStatus}
        stripeDashboardUrl={STRIPE_EXPRESS_DASHBOARD_URL}
        isStandardPlus={isStandardPlus}
        canConnect={(session.user.roles ?? []).includes("tenant_owner")}
      />

      <p className="text-sm text-muted-foreground">
        Margin: <a href="/api/dashboard/finance/margin-report" download className="font-medium text-primary underline-offset-4 hover:underline">gross margin by month (CSV, needs a cost price on your products)</a>. For your GST / VAT return: <a href="/api/dashboard/finance/tax-report" download className="font-medium text-primary underline-offset-4 hover:underline">download the tax summary by month (CSV, last 12 months)</a>.
      </p>

      {/* F-407: disputes carry a response deadline and lost ones are charged back to the tenant, so every plan sees them. */}
      <Suspense fallback={<PanelSkeleton label="Loading disputes" cols={6} />}>
        <DisputesPanel tenantId={tenantId} currency={overview.currency} timeZone={timeZone} />
      </Suspense>

      {isStandardPlus ? (
        <>
          <Suspense fallback={<PanelSkeleton label="Loading payouts" cols={4} />}>
            <PayoutsPanel tenantId={tenantId} timeZone={timeZone} />
          </Suspense>
        </>
      ) : (
        <Card className="border-0 bg-secondary/5 ring-secondary/20">
          <CardHeader>
            <CardTitle className="text-base">Need more than the basics?</CardTitle>
            <CardDescription>
              Upgrade to Standard to unlock refund initiation and payout reconciliation — plus a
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
      {/* Last on purpose: it appears after hydration (dismissal lives in localStorage), and anything above the fold would shift the page (CLS). */}
      <FeeChangeNotice tenantId={tenantId} />
    </div>
  );
}
