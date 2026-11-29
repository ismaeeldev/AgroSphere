import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { getApplicableSetupSteps, getSetupCompletionSignals, isChecklistFullyComplete } from "@/lib/setup-checklist";
import { dismissSetupChecklist } from "@/lib/setup-checklist-dismiss";
import { Suspense } from "react";
import { visibleWidgets } from "@/lib/dashboard-home/widgets";
import { WidgetSkeleton } from "@/components/dashboard/home/shell";
import { KpiSkeleton } from "@/components/dashboard/ui/KpiCard";
import { RevenueWidget, PendingOrdersWidget, LowStockWidget, DisputesWidget, DiagnosesWidget, AiUsageWidget, DemandWidget, SetupChecklistWidget } from "@/components/dashboard/home/HomeWidgets";
import { HomeHero, HomeHeroWidget, LowStockListWidget, QuickActionsBar, QUICK_ACTION_DEFS, RecentOrdersWidget, RevenueTrendWidget } from "@/components/dashboard/home/Panels";
import { greetingFor } from "@/lib/dashboard-home/panels";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { Button } from "@/components/ui/button";
import { Package, ArrowRight, ExternalLink } from "lucide-react";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import type { PlanTier } from "@prisma/client";
import { schemeFor } from "@/lib/tenant-host";

// Staggered entrance (CSS-only so the server-rendered page stays server-rendered; the global
// prefers-reduced-motion guard plus motion-safe: disable it). Tailwind classes, never inline style (CSP).
const STAGGER =
  "[&>*]:motion-safe:animate-in [&>*]:motion-safe:fade-in-0 [&>*]:motion-safe:slide-in-from-bottom-2 [&>*]:motion-safe:duration-700 [&>*]:motion-safe:fill-mode-both " +
  "[&>*:nth-child(2)]:[animation-delay:80ms] [&>*:nth-child(3)]:[animation-delay:160ms] [&>*:nth-child(4)]:[animation-delay:240ms] " +
  "[&>*:nth-child(5)]:[animation-delay:320ms] [&>*:nth-child(6)]:[animation-delay:400ms] [&>*:nth-child(n+7)]:[animation-delay:480ms]";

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

  // Independent reads start together (each is several database round trips): the tenant row, the store timezone and the setup
  // signals (speculative: ignored when the checklist was already dismissed).
  const [tenant, timezone, setupSignals] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, subdomain: true, plan: true, setupChecklistDismissedAt: true },
    }),
    getTenantTimezone(tenantId).catch(() => "UTC"),
    getSetupCompletionSignals(tenantId).catch(() => null),
  ]);
  if (!tenant) return null;

  // Module 12.6: the widget grid below is a pure composition layer over each source module's query.
  const roles = session?.user?.roles ?? [];
  const widgets = new Set(visibleWidgets(roles, tenant.plan));
  const standardPlus = tenant.plan === "standard" || tenant.plan === "business";

  // Home must never offer a link the role cannot open: shortcuts are derived from the SAME role/plan
  // visibility the sidebar uses (lib/dashboard-nav), so a finance user never sees "Manage Orders", etc.
  const allowed = new Set(getVisibleNavSections(roles, tenant.plan as PlanTier).map((n) => n.key));
  const SHORTCUTS = [
    { key: "orders", href: "/dashboard/orders", title: "Manage orders", cta: "View orders", description: "Review incoming farmer orders, process dispatches, handle customer refunds and manage invoices." },
    { key: "products", href: "/dashboard/products", title: "Catalog and products", cta: "View catalog", description: "Configure seeds, fertilizers, pricing, image galleries, crop tags, and stock decrements." },
    { key: "finance", href: "/dashboard/finance", title: "Finance and payouts", cta: "View financials", description: "Track gross sales, platform application fees, net earnings, and Stripe connected payouts." },
    { key: "analytics", href: "/dashboard/analytics", title: "Advanced analytics", cta: "View analytics", description: "Cohort retention, customer lifetime value, product trends and the diagnosis-to-purchase funnel." },
    { key: "case-studies", href: "/dashboard/case-studies", title: "Case studies", cta: "Manage case studies", description: "Publish before-and-after results from farmers who used your products." },
    { key: "storefront-cms", href: "/dashboard/settings/branding", title: "Storefront content", cta: "Edit your store", description: "Update branding, pages, SEO and the sections shown on your store home page." },
  ] as const;
  const quickLinks = SHORTCUTS.filter((q) => allowed.has(q.key));
  const canAddProduct = allowed.has("products");
  const firstName = (session?.user?.name ?? "").trim().split(/\s+/)[0] || null;
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const storeUrl = `${schemeFor()}://${tenant.subdomain}.${rootDomain}`;

  // 6.2 plan-adjusted steps (same source as /dashboard/setup). Skipped entirely once dismissed.
  const setupSteps = tenant.setupChecklistDismissedAt
    ? null
    : getApplicableSetupSteps(tenant.plan, setupSignals ?? (await getSetupCompletionSignals(tenantId)));
  const fullyComplete = setupSteps ? isChecklistFullyComplete(setupSteps) : false;

  // "Add product" lives in the hero; the strip offers the other role/plan-visible shortcuts.
  const quickActions = QUICK_ACTION_DEFS.filter((a) => a.key !== "add-product" && allowed.has(a.nav as never));
  const heroActions = canAddProduct ? (
    <Button nativeButton={false} render={<Link href="/dashboard/products/new" />} className="min-h-11 gap-2 font-medium active:scale-[0.98] motion-reduce:active:scale-100 sm:min-h-9">
      <Package className="size-4" aria-hidden="true" />
      Add product
    </Button>
  ) : undefined;

  const overviewView = (
    <div className="flex max-w-7xl flex-col gap-6">
      <Suspense
        fallback={<HomeHero name={firstName} storeName={tenant.name} greeting={greetingFor(new Date(), timezone)} summary="Here is how your store is doing." actions={heroActions} />}
      >
        <HomeHeroWidget
          tenantId={tenantId}
          name={firstName}
          storeName={tenant.name}
          timezone={timezone}
          show={{ pending: widgets.has("pending"), lowStock: widgets.has("lowStock"), disputes: widgets.has("disputes") }}
          actions={heroActions}
        />
      </Suspense>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <QuickActionsBar actions={quickActions} />
        <a
          href={storeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 rounded-sm font-mono text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-6"
        >
          {storeUrl.replace(/^https?:\/\//, "")}
          <ExternalLink className="size-3" aria-hidden="true" />
          <span className="sr-only">(opens your store in a new tab)</span>
        </a>
      </div>

      <section aria-label="Key figures" className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 ${STAGGER}`}>
        {widgets.has("revenue") ? (
          <Suspense fallback={<KpiSkeleton label="Revenue this month" className="min-h-[7.5rem] sm:min-h-[8.5rem]" />}>
            <RevenueWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("pending") ? (
          <Suspense fallback={<KpiSkeleton label="Open orders" className="min-h-[7.5rem] sm:min-h-[8.5rem]" />}>
            <PendingOrdersWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("lowStock") ? (
          <Suspense fallback={<KpiSkeleton label="Low-stock products" className="min-h-[7.5rem] sm:min-h-[8.5rem]" />}>
            <LowStockWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("disputes") ? (
          <Suspense fallback={<KpiSkeleton label="Open disputes" className="min-h-[7.5rem] sm:min-h-[8.5rem]" />}>
            <DisputesWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
      </section>

      <section aria-label="Trends and work queue" className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 ${STAGGER}`}>
        {widgets.has("revenue") ? (
          <Suspense fallback={<WidgetSkeleton title="Revenue, last 30 days" className="min-h-[29rem] sm:col-span-2 sm:min-h-[26.5rem] lg:col-span-2" />}>
            <RevenueTrendWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("lowStock") ? (
          <Suspense fallback={<WidgetSkeleton title="Needs restocking" className="min-h-80 lg:min-h-[26.5rem]" />}>
            <LowStockListWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("pending") ? (
          <Suspense fallback={<WidgetSkeleton title="Recent orders" className="min-h-[31.25rem] sm:col-span-2 lg:col-span-2" />}>
            <RecentOrdersWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {widgets.has("setup") ? (
          // Module 12.6: LIVE 4-check checklist recomputed on every render, independent of the 6.2 dismissal
          // (which only gates the one-time /dashboard/setup redirect). Gone when complete, back on regression.
          <Suspense fallback={null}>
            <SetupChecklistWidget tenantId={tenantId} />
          </Suspense>
        ) : null}
        {/* Equal-height content, no blank gaps: the long list card spans two columns and the two short cards stack beside it. */}
        {widgets.has("diagnoses") ? (
          <div className="sm:col-span-2 lg:col-span-2 [&>*]:h-full">
            <Suspense fallback={<WidgetSkeleton title="Recent diagnosis requests" className="min-h-80" />}>
              <DiagnosesWidget tenantId={tenantId} />
            </Suspense>
          </div>
        ) : null}
        {widgets.has("aiUsage") || widgets.has("demand") ? (
          <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1 [&>*]:flex-1">
            {widgets.has("aiUsage") ? (
              <Suspense fallback={<WidgetSkeleton title="AI usage today" />}>
                <AiUsageWidget tenantId={tenantId} />
              </Suspense>
            ) : null}
            {widgets.has("demand") ? (
              <Suspense fallback={<WidgetSkeleton title="Customer demand" />}>
                <DemandWidget tenantId={tenantId} standardPlus={standardPlus} />
              </Suspense>
            ) : null}
          </div>
        ) : null}
      </section>

      {quickLinks.length > 0 ? (
        <section aria-labelledby="explore-heading" className="flex flex-col gap-3">
          <h2 id="explore-heading" className="text-sm font-semibold text-foreground">
            Explore your workspace
          </h2>
          <ul className="divide-y overflow-hidden rounded-lg border bg-card shadow-xs">
            {quickLinks.map((q) => (
              <li key={q.key}>
                <Link
                  href={q.href}
                  className="group flex min-h-14 items-center justify-between gap-4 px-4 py-3 outline-none transition-colors duration-150 motion-reduce:transition-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground group-hover:text-primary-ink">{q.title}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{q.description}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary-ink">
                    {q.cta}
                    <ArrowRight className="size-4 transition-transform duration-200 motion-reduce:transition-none group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );

  // Dismissal is read FIRST and short-circuits before ever re-deriving completion. Once
  // setupChecklistDismissedAt is non-null, a later resource deletion (e.g. the tenant's only
  // Product gets archived) must NOT resurrect the redirect or the widget.
  if (tenant.setupChecklistDismissedAt) {
    return overviewView;
  }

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
  // Only roles that can see the setup widget (owner/admin) are redirected; cookies are never written in render.
  if (widgets.has("setup") && cookieStore.get("dashboardJustLoggedIn")?.value === "1") {
    redirect("/dashboard/setup");
  }

  return overviewView;
}
