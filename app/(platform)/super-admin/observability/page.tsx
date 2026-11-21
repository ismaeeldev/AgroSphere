import { guardConsolePage } from "@/lib/platform-settings/page-guard";
import { ObservabilityClient } from "@/components/platform/observability/ObservabilityClient";
import { PageHeader } from "@/components/shared/PageHeader";
import { getCspSummary, type CspSummary } from "@/lib/csp-reports";
import { getRetentionSummary, type RetentionSummary } from "@/lib/retention/summary";
import { getBackupSummary, type BackupSummary } from "@/lib/backup/run";
import { statusPageHref } from "@/lib/status-page";
import { loadObservability, type ObservabilityData } from "@/lib/observability/incidents";

// Module 14.3 - internal tool; access enforced by app/(platform)/layout.tsx guard and the API routes.
export const dynamic = "force-dynamic";

export default async function ObservabilityPage() {
  await guardConsolePage();
  let data: ObservabilityData | null = null;
  let loadError = false;
  const csp: CspSummary | null = await getCspSummary().catch(() => null); // Module 14.4 Security card (counters only)
  const retention: RetentionSummary | null = await getRetentionSummary().catch(() => null); // Module 14.5 Data Lifecycle card
  const backup: BackupSummary | null = await getBackupSummary().catch(() => null); // Module 14.6 Backup row (same card)
  try {
    data = await loadObservability();
  } catch (err) {
    console.error("[observability] page load failed", err);
    loadError = true;
  }
  return (
    <div className="flex max-w-6xl animate-in flex-col gap-6 duration-200 fade-in-50 motion-reduce:animate-none">
      <PageHeader
        title="Observability"
        description="Synthetic uptime checks, AI cost anomalies and recent incidents."
        breadcrumbs={[{ label: "Platform", href: "/super-admin" }, { label: "Observability" }]}
      />
      <p className="text-sm text-muted-foreground">The public status page tenants and visitors see: <a href={statusPageHref()} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">System status<span className="sr-only"> (opens in a new tab)</span></a></p>
      <ObservabilityClient data={data} loadError={loadError} csp={csp} retention={retention} backup={backup} />
    </div>
  );
}

export const metadata = { title: "Observability | AgroSphere" };
