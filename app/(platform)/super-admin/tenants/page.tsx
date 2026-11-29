import { guardConsolePage } from "@/lib/platform-settings/page-guard";
import { prisma } from "@/lib/prisma";
import { getOrderVolumesForTenants, getLastActiveForTenants } from "@/lib/order-volume";
import { loadDormantTenantIds } from "@/lib/platform-analytics/dashboard";
import { getPendingApplicationAge } from "@/lib/pending-application-age";
import { tenantHost } from "@/lib/tenant-host";
import { TenantListClient, type TenantRow } from "@/components/platform/tenants/TenantListClient";
import { PageHeader } from "@/components/shared/PageHeader";
import Link from "next/link";
import type { Prisma, TenantStatus } from "@prisma/client";
import { clampPage, parsePageParams } from "@/lib/list-pagination";

const STATUS_VALUES: Record<string, true> = { pending: true, active: true, suspended: true, rejected: true, cancelled: true };
import { Button } from "@/components/ui/button";

// Tenant has no RLS policy (root identity table, Module 2.6) — a plain read, same as the detail
// page and 5.2's approve/reject routes.
export default async function TenantListPage({ searchParams }: { searchParams?: Promise<{ status?: string; filter?: string; q?: string; plan?: string; page?: string; pageSize?: string }> }) {
  const sp = await searchParams;
  const initialStatus = sp?.status ?? "all";
  const planParam = sp?.plan === "startup" || sp?.plan === "standard" || sp?.plan === "business" ? sp.plan : null;
  const q = (sp?.q ?? "").trim().slice(0, 100);
  const { page: reqPage, pageSize } = parsePageParams({ get: (k) => (sp as Record<string, string | undefined> | undefined)?.[k] ?? null });
  const dormantFilter = sp?.filter === "dormant";
  const inviteFailedFilter = sp?.filter === "invite_failed"; // F-630: owners whose invite email failed and was not re-sent yet
  const guardCtx = await guardConsolePage();
  const isOwner = guardCtx.session?.user?.roles?.includes("platform_owner") ?? false;
  // SA-A-08: cross-tenant reads are attributed to the admin who opened the page (audit row actor), not to "system".
  const readActor = { id: guardCtx.session?.user?.id ?? null, name: guardCtx.session?.user?.name ?? guardCtx.session?.user?.email ?? "platform-admin" };
  // ?filter=dormant (the dashboard "Dormant tenants" tile): the SAME rule + SQL as the tile count (Module 13.2), read through the
  // sanctioned platform-analytics path as ids only; the list itself still comes from the plain Tenant read below.
  let dormantIds: Set<string> | null = null;
  let dormantFailed = false;
  if (dormantFilter) {
    try {
      dormantIds = new Set(await loadDormantTenantIds());
    } catch (err) {
      console.error("[tenants list] dormant filter failed", err);
      dormantFailed = true;
    }
  }
  // U-3: server-side filter + pagination (was: every tenant loaded, enriched and shipped to the browser). A specific status counts the same
  // population as the dashboard tiles (demo and soft-deleted tenants only appear under "All statuses").
  const where: Prisma.TenantWhereInput = {
    ...(initialStatus !== "all" && initialStatus in STATUS_VALUES ? { status: initialStatus as TenantStatus, isDemo: false, deletedAt: null } : {}),
    ...(planParam ? { plan: planParam } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { subdomain: { contains: q, mode: "insensitive" } }] } : {}),
    ...(dormantIds ? { id: { in: [...dormantIds] } } : {}),
    ...(inviteFailedFilter ? { inviteEmailFailedAt: { not: null }, status: "active" as TenantStatus, deletedAt: null } : {}),
  };
  // TTFB: count and page query run together; the page is re-read only when the requested page was past the end.
  const pageQuery = (pg: number) => prisma.tenant.findMany({
    where,
    skip: (pg - 1) * pageSize,
    take: pageSize,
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
      deletedAt: true,
      isDemo: true,
    },
    // The review queue shows the oldest application first (that is also the overdue-first order).
    orderBy: initialStatus === "pending" ? [{ pendingSince: "asc" }, { createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "asc" }],
  });
  const [total, firstTry] = await Promise.all([prisma.tenant.count({ where }), pageQuery(reqPage)]);
  const page = clampPage(reqPage, Math.max(1, Math.ceil(total / pageSize)));
  const tenants = page === reqPage ? firstTry : await pageQuery(page);

  // ONE batched call for the whole page's tenant-ID set — never a per-row aggregate call, per
  // 5.3's spec. This is a live, uncached read at MVP (explicit decision, not a silent gap): see
  // PROJECT-STATE.md for the documented candidate-for-a-60s-TTL-cache note if Module 14's
  // performance testing later finds this a bottleneck at higher tenant counts.
  // Pending/rejected tenants cannot have orders, so they are excluded from the BYPASSRLS query.
  // A failure here degrades only the Orders column (rendered as "—"), not the whole page.
  // TTFB: both enrichment reads are independent, so they run together; each failure degrades only its own column.
  const liveIds = tenants.filter((t) => t.status !== "pending" && t.status !== "rejected").map((t) => t.id);
  const [orderVolumes, lastActive] = await Promise.all([
    getOrderVolumesForTenants(liveIds, readActor).catch((err) => { console.error("[tenants list] order volume query failed", err); return null; }),
    // SRS 2.2.2 "last active" - batched like the volumes.
    getLastActiveForTenants(liveIds, readActor).catch((err) => { console.error("[tenants list] last-active query failed", err); return null; }),
  ]);

  const rows: TenantRow[] = tenants.map((t) => {
    const age = t.status === "pending" ? getPendingApplicationAge(t) : null;
    return {
      id: t.id,
      name: t.name,
      subdomain: t.subdomain,
      host: tenantHost(t.subdomain),
      businessCategory: t.businessCategory,
      plan: t.plan,
      status: t.status,
      stripeOnboardingComplete: t.stripeOnboardingComplete,
      regulatoryReviewStatus: t.regulatoryReviewStatus,
      createdAt: t.createdAt.toISOString(),
      lastActive: lastActive === null ? null : (lastActive[t.id]?.toISOString() ?? "never"),
      orderVolume: orderVolumes === null ? null : (orderVolumes[t.id] ?? 0),
      pendingBusinessDays: age?.businessDays ?? null,
      isOverdue: age?.isOverdue ?? false,
      suspensionReason: t.suspensionReason,
      isDeleted: t.deletedAt !== null,
      isDemo: t.isDemo,
    };
  });

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <PageHeader
        title="Tenants Directory"
        actions={isOwner ? <Button nativeButton={false} size="sm" render={<Link href="/super-admin/tenants/new" />} className="min-h-11">New tenant</Button> : undefined}
        description="Comprehensive registry of registered agricultural merchant stores, subscriptions, and compliance status."
        badge={
          <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-foreground border border-success/40">
            {total} Total
          </span>
        }
        breadcrumbs={[
          { label: "Platform", href: "/super-admin" },
          { label: "Tenants" },
        ]}
      />
      {inviteFailedFilter && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 rounded-lg border bg-muted/40 px-4 py-2 text-sm text-foreground">
          <span>Showing stores whose owner invite email failed ({total}). Open one and use Resend.</span>
          <Link href="/super-admin/tenants" className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">Show all tenants</Link>
        </p>
      )}
      {dormantFilter && (
        <p role={dormantFailed ? "alert" : "status"} className="flex flex-wrap items-center gap-x-3 rounded-lg border bg-muted/40 px-4 py-2 text-sm text-foreground">
          <span>{dormantFailed ? "Could not apply the dormant filter; showing all tenants." : `Showing dormant tenants only (${total}), using the rule set in Settings.`}</span>
          <Link href="/super-admin/tenants" className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">Show all tenants</Link>
        </p>
      )}
      <TenantListClient rows={rows} initialStatus={initialStatus} total={total} page={page} pageSize={pageSize} initialQuery={q} initialPlan={planParam ?? "all"} />
    </div>
  );
}

export const metadata = { title: "Tenants | AgroSphere" };
