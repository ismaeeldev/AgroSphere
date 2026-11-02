import { prisma } from "@/lib/prisma";
import { getOrderVolumesForTenants } from "@/lib/order-volume";
import { getPendingApplicationAge } from "@/lib/pending-application-age";
import { TenantListClient, type TenantRow } from "@/components/platform/tenants/TenantListClient";
import { PageHeader } from "@/components/shared/PageHeader";

// Tenant has no RLS policy (root identity table, Module 2.6) — a plain read, same as the detail
// page and 5.2's approve/reject routes.
export default async function TenantListPage() {
  const tenants = await prisma.tenant.findMany({
    select: {
      id: true,
      name: true,
      subdomain: true,
      businessCategory: true,
      plan: true,
      status: true,
      stripeOnboardingComplete: true,
      regulatoryReviewStatus: true,
      createdAt: true,
      pendingSince: true,
      updatedAt: true,
      suspensionReason: true,
    },
    orderBy: { createdAt: "desc" },
  });

  // ONE batched call for the whole page's tenant-ID set — never a per-row aggregate call, per
  // 5.3's spec. This is a live, uncached read at MVP (explicit decision, not a silent gap): see
  // PROJECT-STATE.md for the documented candidate-for-a-60s-TTL-cache note if Module 14's
  // performance testing later finds this a bottleneck at higher tenant counts.
  const orderVolumes = await getOrderVolumesForTenants(tenants.map((t) => t.id));

  const rows: TenantRow[] = tenants.map((t) => {
    const age = t.status === "pending" ? getPendingApplicationAge(t) : null;
    return {
      id: t.id,
      name: t.name,
      subdomain: t.subdomain,
      businessCategory: t.businessCategory,
      plan: t.plan,
      status: t.status,
      stripeOnboardingComplete: t.stripeOnboardingComplete,
      regulatoryReviewStatus: t.regulatoryReviewStatus,
      createdAt: t.createdAt.toISOString(),
      lastActive: t.updatedAt.toISOString(),
      orderVolume: orderVolumes[t.id] ?? 0,
      pendingBusinessDays: age?.businessDays ?? null,
      isOverdue: age?.isOverdue ?? false,
      suspensionReason: t.suspensionReason,
    };
  });

  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeader
        title="Tenants Directory"
        description="Comprehensive registry of registered agricultural merchant stores, subscriptions, and compliance status."
        badge={
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
            {rows.length} Total
          </span>
        }
        breadcrumbs={[
          { label: "Platform", href: "/super-admin" },
          { label: "Tenants" },
        ]}
      />
      <TenantListClient rows={rows} />
    </div>
  );
}
