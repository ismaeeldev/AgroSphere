import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { getApplicableSetupSteps, getSetupCompletionSignals, isChecklistFullyComplete } from "@/lib/setup-checklist";
import { dismissSetupChecklist } from "@/lib/setup-checklist-dismiss";
import { SetupChecklistWidget } from "@/components/dashboard/setup/SetupChecklistWidget";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatCard } from "@/components/shared/StatCard";
import { Button } from "@/components/ui/button";
import { Package, ShoppingBag, Users, TrendingUp, ArrowRight, Store } from "lucide-react";

// Module 6.2 (SRS 3.2) — dashboard home. Two responsibilities land here beyond the page's own
// eventual Module 6+ content: (1) the one-time "just logged in" redirect to /dashboard/setup, and
// (2) the compact setup-progress widget, shown only while the checklist is neither complete nor
// dismissed.
export default async function DashboardPage() {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) {
    // The shared layout guard already redirects unauthenticated sessions before this page ever
    // renders — this is just a defensive type-narrowing fallback, never reachable in practice.
    return null;
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, subdomain: true, plan: true, setupChecklistDismissedAt: true },
  });
  if (!tenant) return null;

  // Counts for operational overview
  const [productCount, orderCount, staffCount] = await Promise.all([
    prisma.product.count({ where: { tenantId } }).catch(() => 0),
    prisma.order.count({ where: { tenantId } }).catch(() => 0),
    prisma.user.count({ where: { tenantId } }).catch(() => 0),
  ]);

  const overviewView = (
    <div className="flex flex-col gap-8 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeader
        title={`${tenant.name} Overview`}
        description={
          <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
            <span>https://{tenant.subdomain}.agrosphere.test</span>
          </div>
        }
        actions={
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/products/new" />}
            className="gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-medium shadow-sm transition-transform active:scale-[0.98]"
          >
            <Package className="size-4" />
            Add Product
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Products"
          value={productCount}
          icon={Package}
          description="In catalog inventory"
        />
        <StatCard
          title="Total Orders"
          value={orderCount}
          icon={ShoppingBag}
          description="Fulfilled and pending"
        />
        <StatCard
          title="Team Staff"
          value={staffCount}
          icon={Users}
          description="Active dashboard staff"
        />
        <StatCard
          title="Current Plan"
          value={tenant.plan ? tenant.plan.toUpperCase() : "STARTER"}
          icon={TrendingUp}
          description="Agricultural merchant tier"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Link
          href="/dashboard/orders"
          className="group flex flex-col justify-between rounded-xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-sm"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-foreground group-hover:text-primary">
                Manage Orders
              </span>
              <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-transform" />
            </div>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Review incoming farmer orders, process dispatches, handle customer refunds and manage invoices.
            </p>
          </div>
          <div className="mt-4 text-xs font-semibold text-primary">
            View orders →
          </div>
        </Link>

        <Link
          href="/dashboard/products"
          className="group flex flex-col justify-between rounded-xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-sm"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-foreground group-hover:text-primary">
                Catalog & Products
              </span>
              <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-transform" />
            </div>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Configure seeds, fertilizers, pricing, image galleries, crop tags, and stock decrements.
            </p>
          </div>
          <div className="mt-4 text-xs font-semibold text-primary">
            View catalog →
          </div>
        </Link>

        <Link
          href="/dashboard/finance"
          className="group flex flex-col justify-between rounded-xl border bg-card p-5 transition-all hover:border-primary/40 hover:shadow-sm"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-foreground group-hover:text-primary">
                Finance & Payouts
              </span>
              <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-transform" />
            </div>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Track gross sales, platform application fees, net earnings, and Stripe connected payouts.
            </p>
          </div>
          <div className="mt-4 text-xs font-semibold text-primary">
            View financials →
          </div>
        </Link>
      </div>
    </div>
  );

  // Dismissal is read FIRST and short-circuits before ever re-deriving completion. Once
  // setupChecklistDismissedAt is non-null, a later resource deletion (e.g. the tenant's only
  // Product gets archived) must NOT resurrect the redirect or the widget.
  if (tenant.setupChecklistDismissedAt) {
    return overviewView;
  }

  const signals = await getSetupCompletionSignals(tenantId);
  const steps = getApplicableSetupSteps(tenant.plan, signals);
  const fullyComplete = isChecklistFullyComplete(steps);

  if (fullyComplete) {
    // Automatic permanent dismissal — reuses the SAME write dismissSetupChecklist uses for the
    // manual "Skip setup guide" action, never a duplicate code path. This happens synchronously,
    // in this same render, before the widget-visibility decision below.
    await dismissSetupChecklist(tenantId);
    return overviewView;
  }

  // dashboardJustLoggedIn is read exactly once: present + not dismissed + not fully complete ->
  // redirect. The cookie is never re-set here, so it expires on its own (maxAge: 5) and every
  // subsequent /dashboard visit within the same session simply falls through to rendering the
  // widget below instead of redirecting again.
  const cookieStore = await cookies();
  if (cookieStore.get("dashboardJustLoggedIn")?.value === "1") {
    redirect("/dashboard/setup");
  }

  const completedCount = steps.filter((s) => s.isComplete).length;

  return (
    <div className="space-y-6">
      <SetupChecklistWidget completedCount={completedCount} totalCount={steps.length} />
      {overviewView}
    </div>
  );
}
