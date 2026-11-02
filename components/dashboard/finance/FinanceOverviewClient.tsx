"use client";

import { useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ExternalLink, Loader2, Minus, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton as Skeleton } from "@/components/shared/LoadingSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatMoney } from "@/lib/discounts/shared";
import { FINANCE_RANGES, type FinanceRange } from "@/lib/finance/ranges";
import type { FinanceOverview, PayoutStatusKind, TopProductRow } from "@/lib/finance/queries";
import { RevenueChart } from "./RevenueChart";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// ThemeGuideline 8.7a status-indicator convention (dot + label, never colour alone) — a tenant's
// Stripe onboarding state is that section's own example.
const PAYOUT_LABELS: Record<PayoutStatusKind, { value: string; detail: string; dot: string }> = {
  not_connected: { value: "Not connected", detail: "Connect Stripe to receive payouts", dot: "bg-muted-foreground" },
  onboarding_incomplete: { value: "Setup incomplete", detail: "Finish Stripe onboarding to get paid", dot: "bg-warning" },
  active: { value: "Active", detail: "Paid out on Stripe's schedule", dot: "bg-secondary" },
};

function StatTile({
  label,
  value,
  detail,
  loading,
  dot,
}: {
  label: string;
  value: string;
  detail?: React.ReactNode;
  loading: boolean;
  dot?: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      {loading ? (
        <Skeleton className="mt-1 h-8 w-28" />
      ) : (
        <p className="mt-1 flex items-center gap-2 text-2xl font-bold tabular-nums sm:text-3xl">
          {dot && <span className={cn("h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden="true" />}
          {value}
        </p>
      )}
      {detail && <div className="mt-1 text-xs text-muted-foreground">{detail}</div>}
    </div>
  );
}

function Trend({ row }: { row: TopProductRow }) {
  if (row.previousUnits === null) {
    return <span className="text-xs font-medium text-muted-foreground">New</span>;
  }
  const delta = row.previousUnits === 0 ? 0 : ((row.units - row.previousUnits) / row.previousUnits) * 100;
  const rounded = Math.round(delta);
  if (rounded === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
        <Minus className="h-3 w-3" aria-hidden="true" /> 0%
      </span>
    );
  }
  const up = rounded > 0;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", up ? "text-success" : "text-destructive")}>
      {up ? <ArrowUpRight className="h-3 w-3" aria-hidden="true" /> : <ArrowDownRight className="h-3 w-3" aria-hidden="true" />}
      {up ? "+" : ""}
      {rounded}%<span className="sr-only">{up ? " increase" : " decrease"}</span>
    </span>
  );
}

export function FinanceOverviewClient({
  initial,
  payoutStatus,
  stripeDashboardUrl,
  isStandardPlus,
}: {
  initial: FinanceOverview;
  payoutStatus: PayoutStatusKind;
  stripeDashboardUrl: string;
  isStandardPlus: boolean;
}) {
  const [data, setData] = useState<FinanceOverview>(initial);
  const [range, setRange] = useState<FinanceRange>(initial.range);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  async function selectRange(next: FinanceRange) {
    if (next === range) return;
    setRange(next);
    setLoading(true);
    const id = ++requestId.current;
    try {
      const res = await fetch(`/api/dashboard/finance/overview?range=${next}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (id === requestId.current) setData(body as FinanceOverview);
    } catch (err) {
      if (id === requestId.current) {
        setRange(data.range);
        toast.error(apiErrorMessage(err, "Couldn't load revenue for that period — check your connection and try again."));
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  const { summary, currency } = data;
  const rangeMeta = FINANCE_RANGES.find((r) => r.value === range)!;
  const payout = PAYOUT_LABELS[payoutStatus];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Finance</h1>
          <p className="text-sm text-muted-foreground">Paid orders only — refunded orders are already taken out.</p>
        </div>
        <div role="radiogroup" aria-label="Date range" className="inline-flex flex-wrap rounded-lg bg-muted p-1">
          {FINANCE_RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={range === r.value}
              onClick={() => void selectRange(r.value)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                FOCUS_RING,
                range === r.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* items-start: the Payout tile carries the disclosure line beneath it, so stretching would
          make the other three tiles taller than the Payout tile itself. */}
      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy={loading}>
        <StatTile
          label="Revenue"
          value={formatMoney(summary.revenue, currency)}
          loading={loading}
          detail={
            summary.refundedCount > 0
              ? `After ${formatMoney(summary.refundedAmount, currency)} refunded (${summary.refundedCount} ${summary.refundedCount === 1 ? "order" : "orders"})`
              : range === "ytd"
                ? "Year to date"
                : `Last ${rangeMeta.label}`
          }
        />
        <StatTile label="Order Count" value={summary.orderCount.toLocaleString()} loading={loading} detail="Paid orders" />
        <StatTile
          label="Average Order Value"
          value={summary.orderCount > 0 ? formatMoney(summary.averageOrderValue, currency) : "—"}
          loading={loading}
          detail="Revenue ÷ paid orders"
        />
        <div className="flex flex-col gap-1.5">
          <StatTile label="Payout Status" value={payout.value} loading={false} detail={payout.detail} dot={payout.dot} />
          {/* SRS 3.5.3 disclosure: payout cadence is Stripe's (tenant-configurable in Stripe's own
              Express dashboard), NOT an AgroSphere setting. */}
          <p className="px-1 text-xs text-muted-foreground">
            Payout schedule is managed in your Stripe Express dashboard.{" "}
            <a
              href={stripeDashboardUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("inline-flex items-center gap-0.5 rounded-sm font-medium text-primary underline-offset-4 hover:underline", FOCUS_RING)}
            >
              Open Stripe
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </p>
        </div>
      </div>

      <section className="rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="revenue-chart-title">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="revenue-chart-title" className="text-base font-semibold">
            Revenue over time
          </h2>
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
        </div>
        {!data.hasAnySales ? (
          <EmptyState
            icon={TrendingUp}
            title="No sales yet"
            description="Revenue will appear here once your first order is paid."
          />
        ) : loading ? (
          <Skeleton className="h-64 w-full sm:h-72" />
        ) : (
          <RevenueChart series={data.series} range={data.range} currency={currency} />
        )}
      </section>

      {isStandardPlus && (
        <section className="flex flex-col gap-3" aria-labelledby="top-products-title">
          <div>
            <h2 id="top-products-title" className="text-base font-semibold">
              Top-selling products
            </h2>
            <p className="text-sm text-muted-foreground">By units sold, {rangeMeta.label.toLowerCase()}, compared with the {rangeMeta.comparison}.</p>
          </div>
          {/* < sm: compact list (name + units/revenue + trend) so revenue is never scrolled off-screen. */}
          <ul className="flex flex-col divide-y rounded-lg border bg-card sm:hidden" aria-busy={loading}>
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <li key={i} className="p-3">
                  <Skeleton className="h-5 w-full" />
                </li>
              ))
            ) : !data.topProducts || data.topProducts.length === 0 ? (
              <li className="px-3 py-8 text-center text-sm text-muted-foreground">No paid orders in this period yet.</li>
            ) : (
              data.topProducts.map((p) => (
                <li key={p.productId} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {p.units.toLocaleString()} {p.units === 1 ? "unit" : "units"} · {formatMoney(p.revenue, currency)}
                    </p>
                  </div>
                  <Trend row={p} />
                </li>
              ))
            )}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border bg-card sm:block">
            <Table>
              <TableHeader>
                <TableRow className="h-10 bg-muted/50 hover:bg-muted/50">
                  <TableHead className="px-4 text-xs uppercase tracking-wide">Product</TableHead>
                  <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Units</TableHead>
                  <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Revenue</TableHead>
                  <TableHead className="px-4 text-right text-xs uppercase tracking-wide">Trend</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={4} className="px-4">
                        <Skeleton className="h-5 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : !data.topProducts || data.topProducts.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      No paid orders in this period yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  data.topProducts.map((p) => (
                    <TableRow key={p.productId} className="h-12">
                      <TableCell className="max-w-[16rem] truncate px-4 font-medium">{p.name}</TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm tabular-nums">{p.units.toLocaleString()}</TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm tabular-nums">{formatMoney(p.revenue, currency)}</TableCell>
                      <TableCell className="px-4 text-right">
                        <Trend row={p} />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
    </div>
  );
}
