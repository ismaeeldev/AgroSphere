import { notFound } from "next/navigation";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Banner } from "@/components/shared/Banner";
import { EmptyState } from "@/components/shared/EmptyState";
import { KpiCard } from "@/components/platform/ui/KpiCard";
import { Timeline } from "@/components/platform/ui/Timeline";
import { TenantHealthCard } from "@/components/platform/ui/TenantHealthCard";

// Dev-only component gallery (static fixtures, no data access). 404s in production builds, so it is never reachable on a deployed host.
export const dynamic = "force-dynamic";
export const metadata = { title: "Component gallery | AgroSphere" };

export default function DevGalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <PageHeader title="Component gallery" description="Super Admin components in every state. Development only." breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Component gallery" }]} />
      <section aria-labelledby="g-kpi" className="flex flex-col gap-3">
        <h2 id="g-kpi" className="text-sm font-semibold">KPI cards</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard title="Active tenants" numeric={128} definition="Tenants with status active at the end of the selected period." change={{ value: "4.2%", trend: "up", label: "vs last month" }} sparkline={[3, 5, 4, 7, 8, 8, 10]} />
          <KpiCard title="MRR" value="$4,210.00" change={{ value: "1.1%", trend: "down" }} />
          <KpiCard title="Churned" numeric={0} change={{ value: "0", trend: "neutral" }} />
          <KpiCard title="Unavailable metric" value={null} />
        </div>
      </section>
      <section aria-labelledby="g-status" className="flex flex-col gap-3">
        <h2 id="g-status" className="text-sm font-semibold">Status chips</h2>
        <div className="flex flex-wrap gap-2">
          {["active", "suspended", "pending", "failed", "paid"].map((s) => <StatusBadge key={s} status={s}>{s}</StatusBadge>)}
        </div>
      </section>
      <section aria-labelledby="g-banner" className="flex flex-col gap-3">
        <h2 id="g-banner" className="text-sm font-semibold">Banners</h2>
        <Banner variant="info" title="Scheduled maintenance">Billing jobs pause Sunday 02:00 UTC.</Banner>
        <Banner variant="warning" title="Payment failing">Three tenants are in grace.</Banner>
        <Banner variant="destructive" title="Webhook delivery failing">Stripe events are not being processed.</Banner>
      </section>
      <section aria-labelledby="g-health" className="grid gap-4 lg:grid-cols-2">
        <h2 id="g-health" className="sr-only">Tenant health and timeline</h2>
        <TenantHealthCard
          name="Throwaway Farm Supplies With A Very Long Name That Must Truncate"
          signals={[
            { label: "Subscription", value: "Active", state: "ok" },
            { label: "Last order", value: "9 days ago", state: "warn" },
            { label: "Failed payments (30d)", value: "3", state: "bad" },
            { label: "Storage", value: "Not measured", state: "unknown" },
          ]}
        />
        <div className="rounded-xl border bg-card p-5">
          <Timeline
            entries={[
              { id: "1", at: "2026-11-17T09:12:00Z", title: "Tenant suspended", actor: "owner@example.test", tone: "danger", detail: "Reason: chargeback" },
              { id: "2", at: "2026-11-16T14:00:00Z", title: "Plan changed to Standard", actor: "staff@example.test", tone: "success" },
              { id: "3", at: "2026-11-10T08:30:00Z", title: "Tenant created" },
            ]}
          />
        </div>
      </section>
      <section aria-labelledby="g-empty" className="flex flex-col gap-3">
        <h2 id="g-empty" className="text-sm font-semibold">Empty state</h2>
        <EmptyState icon={Search} title="No tenants match" description="Clear a filter to see more results." />
      </section>
    </div>
  );
}
