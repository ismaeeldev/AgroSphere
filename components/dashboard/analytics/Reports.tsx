import { BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { TABLE_SHELL, TABLE_HEAD_ROW, TABLE_ROW } from "@/components/shared/table-styles";
import { EmptyState } from "@/components/shared/EmptyState";
import { ChartSkeleton } from "@/components/shared/LoadingSkeleton";
import { ExportCsvButton } from "@/components/dashboard/ui/ExportCsvButton";
import { cohortCsv, funnelCsv, trendCsv } from "@/lib/dashboard/chart-export";
import { formatValue } from "@/lib/dashboard/chart-math";
import { attempt, formatMinor } from "@/components/dashboard/home/shell";
import { getCohortRetention, getCustomerLifetimeValue, getDiagnosisFunnel, getProductPerformanceTrend, type CohortRow, type DiagnosisFunnel } from "@/lib/analytics/queries";
import { RetryPanel, TrendChart } from "./AnalyticsClient";
import { FunnelChart } from "@/components/dashboard/charts/FunnelChart";
import { Heatmap } from "@/components/dashboard/charts/Heatmap";

// Module 12.6 - the four report bodies. Each catches its own failure (inline text-destructive + Retry)
// and has its own empty state; skeletons are supplied by the page's per-tab <Suspense>.

const NOT_ENOUGH = "Not enough data yet";
const safeInt = (n: number) => (Number.isFinite(n) ? n : 0);

export function ReportSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading report" className="mt-3">
      <ChartSkeleton />
    </div>
  );
}

function Empty({ description }: { description: string }) {
  // EmptyState's action prop is client-callback based; these reports have no in-page action, so omit it.
  return <EmptyState icon={BarChart3} title={NOT_ENOUGH} description={description} className="min-h-64" />;
}

export function CohortTable({ rows }: { rows: CohortRow[] }) {
  if (rows.length === 0) return <Empty description="Cohorts appear once customers have signed up and placed orders." />;
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Cohort Retention Matrix</h2>
          <p className="mt-0.5 max-w-3xl text-xs text-muted-foreground">Share of each signup-month cohort that placed a paid order, by months since signup (up to 12). The current month is still in progress.</p>
        </div>
        <ExportCsvButton csv={cohortCsv(rows)} filename="cohort-retention.csv" label="Export Cohort CSV" />
      </div>
      <Heatmap
        caption="Customer retention by signup month cohort"
        rowLabel="Cohort"
        metaLabel="Customers"
        rowHeaders={rows.map((r) => ({ key: r.cohort, label: r.cohort, meta: safeInt(r.size).toLocaleString("en-US") }))}
        colHeaders={Array.from({ length: 12 }, (_, k) => `M${k}`)}
        cells={rows.map((r) => r.cells)}
        format={(v) => `${v}%`}
      />
    </div>
  );
}

export async function CohortReport({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getCohortRetention(tenantId));
  if (!r.ok) return <RetryPanel label="Cohort retention" />;
  return <CohortTable rows={r.value} />;
}

export function ClvView({ averageMinor, payingCustomers, currency }: { averageMinor: number; payingCustomers: number; currency: string }) {
  if (payingCustomers === 0) return <Empty description="Lifetime value needs at least one customer with a paid order." />;
  return (
    <div className="flex min-h-64 flex-col justify-between rounded-xl border border-border/80 bg-card p-6 shadow-xs backdrop-blur-xs">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Customer Value Benchmark</p>
        <h2 className="text-base font-semibold text-foreground">Average Customer Lifetime Value</h2>
        <p className="font-mono text-4xl font-bold tracking-tight tabular-nums text-foreground sm:text-5xl">{formatMinor(averageMinor, currency)}</p>
      </div>
      <div className="rounded-xl border border-border/60 bg-muted/20 p-4">
        <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">
          Net of refunds, tax included. Counts paid orders but not those awaiting oversold resolution, so it can differ slightly from Finance revenue. Across <span className="font-mono font-semibold text-foreground">{safeInt(payingCustomers).toLocaleString("en-US")}</span> paying {payingCustomers === 1 ? "customer" : "customers"}. Shown as one unified metric based on authenticated checkout retention.
        </p>
      </div>
    </div>
  );
}

export async function ClvReport({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getCustomerLifetimeValue(tenantId));
  if (!r.ok) return <RetryPanel label="Lifetime value" />;
  return <ClvView {...r.value} />;
}

export async function TrendReport({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getProductPerformanceTrend(tenantId));
  if (!r.ok) return <RetryPanel label="Product trend" />;
  {
    const t = r.value;
    if (t.products.length === 0) return <Empty description="Product trends appear once paid orders exist in the last 6 months." />;
    return (
      <div className="flex flex-col gap-5 rounded-xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Product Performance Trend</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Monthly product revenue trends over the last 6 months.</p>
          </div>
          <ExportCsvButton csv={trendCsv(t.months, t.products.map((p) => ({ name: p.name, seriesMinor: p.seriesMinor })), t.currency)} filename="product-trend.csv" label="Export Trend CSV" />
        </div>
        <TrendChart months={t.months} series={t.products.map((p) => ({ name: p.name, seriesMinor: p.seriesMinor }))} currency={t.currency} />
        <div className={cn(TABLE_SHELL, "rounded-xl border border-border/80 bg-card shadow-2xs overflow-hidden")} role="region" aria-label="Monthly revenue by product, scrolls sideways on small screens" tabIndex={0}>
          <table className="w-full min-w-[32rem] border-collapse text-sm tabular-nums">
            <caption className="sr-only">Monthly revenue for the top products</caption>
            <thead>
              <tr className={cn(TABLE_HEAD_ROW, "border-b border-border/80 bg-muted/40")}>
                <th scope="col" className="py-2.5 pl-4 pr-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Product</th>
                {t.months.map((m) => (
                  <th key={m} scope="col" className="px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">{m}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {t.products.map((p) => (
                <tr key={p.productId} className={cn(TABLE_ROW, "transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none")}>
                  <th scope="row" className="max-w-48 truncate py-2.5 pl-4 pr-3 text-left font-medium text-foreground">{p.name}</th>
                  {p.seriesMinor.map((v, i) => (
                    <td key={i} className="px-3 py-2.5 text-right font-mono text-sm font-semibold tabular-nums text-foreground">{formatValue(v, { kind: "money", currency: t.currency })}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
}

export function FunnelView({ f }: { f: DiagnosisFunnel }) {
  if (f.submitted === 0) return <Empty description="The funnel fills in once farmers submit diagnoses from your storefront." />;
  const steps = [
    { label: "Submitted", value: f.submitted },
    { label: "Recommendation given", value: f.recommendationGiven },
    { label: "Resulting order placed", value: f.orderPlaced },
  ];
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Diagnosis to Purchase Funnel</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Conversion from disease scans to recommended product checkout.</p>
        </div>
        <ExportCsvButton csv={funnelCsv(steps)} filename="diagnosis-funnel.csv" label="Export Funnel CSV" />
      </div>
      <FunnelChart className="min-h-64" ariaLabel="Diagnosis funnel: submitted, recommendation given, resulting order placed" steps={steps} />
    </div>
  );
}

export async function FunnelReport({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getDiagnosisFunnel(tenantId));
  if (!r.ok) return <RetryPanel label="Diagnosis funnel" />;
  return <FunnelView f={r.value} />;
}
