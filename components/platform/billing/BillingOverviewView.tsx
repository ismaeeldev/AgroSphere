import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { StatCard } from "@/components/shared/StatCard";
import { EmptyState } from "@/components/shared/EmptyState";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { BillingOverview } from "@/lib/billing/overview";
import { RetryButton } from "./RetryButton";

// Module 13.1 - presentational overview (server-renderable). Money arrives as integer minor units.
export const money = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number.isFinite(minor) ? minor / 100 : 0);
const TIER_LABEL = { startup: "Startup", standard: "Standard", business: "Business" } as const;
const STAGE_LABEL = { grace: "In grace period", final_notice: "Final notice", suspended: "Suspended" } as const;

/** "+12.5%" / "-3.0%" from integer basis points (exact); "n/a" when the previous window had no revenue. */
export function formatChangeBps(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps)) return "n/a";
  const abs = Math.abs(bps);
  const text = `${(abs / 100).toFixed(1)}%`;
  return bps > 0 ? `+${text}` : bps < 0 ? `-${text}` : text;
}

export function MrrTrendCard({ trend }: { trend: NonNullable<BillingOverview["trend"]> }) {
  const max = Math.max(1, ...trend.buckets);
  const w = 120, h = 32;
  const step = trend.buckets.length > 1 ? w / (trend.buckets.length - 1) : w;
  const points = trend.buckets.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(" ");
  const dir = trend.changeBps === null ? "no prior revenue to compare" : trend.changeBps > 0 ? "up" : trend.changeBps < 0 ? "down" : "flat";
  return (
    <section aria-labelledby="mrr-trend-h" className="flex flex-col gap-2 rounded-xl border bg-card p-5 shadow-xs">
      <h2 id="mrr-trend-h" className="font-heading text-base font-semibold">Revenue trend</h2>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{money(trend.currentMinor)}</p>
          <p className="text-sm text-muted-foreground">
            Paid in the last 30 days vs {money(trend.previousMinor)} in the 30 before:{" "}
            <span className="font-medium text-foreground" data-trend-change>{formatChangeBps(trend.changeBps)}</span>
          </p>
        </div>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Paid invoices per 10 days over the last 60 days, trend ${dir}`} className="text-primary-ink">
          <line x1="0" y1={h - 1} x2={w} y2={h - 1} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 3" />
          {max > 1 && <polygon points={`0,${h} ${points} ${w},${h}`} fill="currentColor" fillOpacity="0.1" />}
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity={max > 1 ? 1 : 0.35} />
        </svg>
      </div>
      <p className="text-xs text-muted-foreground">Sum of paid platform invoices from non-demo tenants. A 30-day paid total approximates MRR for monthly billing; the MRR tile above is the live figure at current prices.</p>
    </section>
  );
}

export function BillingOverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading billing overview">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse motion-reduce:animate-none rounded-xl bg-muted" />)}
      </div>
      <div className="h-48 animate-pulse motion-reduce:animate-none rounded-xl bg-muted" />
    </div>
  );
}

export function BillingOverviewView({ overview, error }: { overview: BillingOverview | null; error?: boolean }) {
  if (error || !overview) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border p-6" role="alert">
        <p className="text-sm text-destructive">Could not load the billing overview. Check your connection and try again.</p>
        <RetryButton />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Platform MRR" value={money(overview.mrrMinor)} description="Active, non-demo tenants at their effective price" />
        {overview.tiers.map((t) => (
          <StatCard key={t.tier} title={`${TIER_LABEL[t.tier] ?? t.tier} subscriptions`} value={t.activeSubscriptions.toLocaleString("en-US")} description={`${money(t.mrrMinor)} per month`} />
        ))}
      </div>
      {overview.trend && <MrrTrendCard trend={overview.trend} />}
      <section aria-labelledby="overdue-h" className="flex flex-col gap-2">
        <h2 id="overdue-h" className="font-heading text-base font-semibold">Overdue invoices</h2>
        {overview.overdue.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="No overdue invoices" description="Every platform invoice is paid or still within its first attempt." />
        ) : (
          <div className="relative overflow-x-auto rounded-xl border bg-card shadow-2xs">
            <Table className="min-w-[680px]">
              <caption className="sr-only">Tenants with an unpaid invoice</caption>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead scope="col">Tenant</TableHead>
                  <TableHead scope="col">Subdomain</TableHead>
                  <TableHead scope="col" className="text-right">Amount overdue</TableHead>
                  <TableHead scope="col" className="text-right">Days overdue</TableHead>
                  <TableHead scope="col">Dunning stage</TableHead>
                  <TableHead scope="col" className="text-right"><span className="sr-only">Invoices</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.overdue.map((o) => (
                  <TableRow key={o.invoiceId}>
                    <TableCell className="max-w-[16rem] whitespace-normal break-words"><Link className="inline-flex min-h-11 items-center font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" href={`/super-admin/tenants/${o.tenantId}`}>{o.tenantName}</Link></TableCell>
                    <TableCell className="whitespace-normal break-all text-muted-foreground">{o.subdomain}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(o.amountDueMinor)}</TableCell>
                    <TableCell className="text-right tabular-nums">{Number.isFinite(o.daysOverdue) ? o.daysOverdue.toLocaleString("en-US") : "0"}</TableCell>
                    <TableCell>{STAGE_LABEL[o.stage] ?? "Unknown"}</TableCell>
                    <TableCell className="text-right"><Link className="inline-flex min-h-11 items-center whitespace-nowrap underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" href={`/super-admin/billing?tenant=${encodeURIComponent(o.tenantId)}#invoices`} aria-label={`Invoice history for ${o.tenantName}`}>Invoice history</Link></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Grace period: {overview.graceDays} {overview.graceDays === 1 ? "day" : "days"} from the first failed payment.</p>
      </section>
    </div>
  );
}
