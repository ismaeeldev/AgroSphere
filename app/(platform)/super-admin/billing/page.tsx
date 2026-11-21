import { PageHeader } from "@/components/shared/PageHeader";
import { BillingOverviewView } from "@/components/platform/billing/BillingOverviewView";
import { UsagePanel } from "@/components/platform/billing/UsagePanel";
import { requireOwnerPage } from "@/lib/billing/owner-page";
import { getBillingOverview, type BillingOverview } from "@/lib/billing/overview";
import { prisma } from "@/lib/prisma";
import { PlatformStripeStatusBadge } from "@/components/platform/billing/PlatformStripeStatusBadge";
import { getPlatformStripeLiveModeStatus } from "@/lib/stripe/platform-status";

// Module 13.1 - platform_owner only (SRS 2.8).
export const dynamic = "force-dynamic";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: initialTenantId } = await searchParams;
  await requireOwnerPage();
  let overview: BillingOverview | null = null;
  let error = false;
  try {
    overview = await getBillingOverview();
  } catch (err) {
    console.error("[billing] overview failed", err);
    error = true;
  }
  const tenants = await prisma.tenant.findMany({ where: { status: { in: ["active", "suspended"] }, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }).catch(() => []);
  const stripeLive = await getPlatformStripeLiveModeStatus();
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeader title="Billing" description="Platform subscription revenue, overdue invoices and per-tenant usage." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Billing" }]} />
      <PlatformStripeStatusBadge s={stripeLive} />
      <BillingOverviewView overview={overview} error={error} />
      <UsagePanel tenants={tenants} initialTenantId={initialTenantId} />
    </div>
  );
}

export const metadata = { title: "Platform billing | AgroSphere" };
