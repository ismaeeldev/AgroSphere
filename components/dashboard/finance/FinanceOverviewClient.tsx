"use client";

import { useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ExternalLink, Loader2, Minus, TrendingUp } from "lucide-react";
import { toast } from "@/lib/toast";
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton as Skeleton } from "@/components/shared/LoadingSkeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatMoney } from "@/lib/discounts/shared";
import { FINANCE_RANGES, type FinanceRange } from "@/lib/finance/ranges";
import type { FinanceOverview, PayoutStatusKind, TopProductRow } from "@/lib/finance/queries";
import dynamic from "next/dynamic";
import { ExportCsvButton } from "@/components/dashboard/ui/ExportCsvButton";
import { revenueChartData, revenueCsv, topProductsCsv } from "@/lib/dashboard/chart-export";
import { HorizontalBarChart } from "@/components/dashboard/charts/lazy";
import { toMinor } from "@/lib/dashboard/chart-math";
import { StripeFeeInfo } from "@/components/dashboard/payments/StripeFeeInfo";

// recharts is loaded lazily and client-only (same pattern as the Home revenue chart) so the Finance route's first paint never waits on it.
const RevenueChart = dynamic(() => import("./RevenueChart").then((m) => m.RevenueChart), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="h-64 w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none sm:h-72" />,
});

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// ThemeGuideline 8.7a status-indicator convention (dot + label, never colour alone) — a tenant's
// Stripe onboarding state is that section's own example.
const PAYOUT_LABELS: Record<PayoutStatusKind, { value: string; detail: string; dot: string }> = {
  not_connected: { value: "Not connected", detail: "Connect Stripe to receive payouts", dot: "bg-muted-foreground" },
  onboarding_incomplete: { value: "Setup incomplete", detail: "Finish Stripe onboarding to get paid", dot: "bg-warning" },
  active: { value: "Active", detail: "Paid out on Stripe's schedule", dot: "bg-secondary" },
};

// CSS-only entrance (a framer-motion initial style rendered on the server stayed at opacity 0 for reduced-motion users).
const ENTER = "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-500 motion-safe:fill-mode-both";

function StatTile({
  label,
  value,
  detail,
  loading,
  dot,
}: {
  label: React.ReactNode;
  value: string;
  detail?: React.ReactNode;
  loading: boolean;
  dot?: string;
}) {
  return (
    <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-border/80 bg-card/95 p-5 shadow-xs backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-md motion-reduce:transition-none motion-reduce:hover:transform-none">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
        {dot && (
          <span className="flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
            <span className={cn("size-2 shrink-0 rounded-full", dot)} aria-hidden="true" />
            Live
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="my-3 h-8 w-28" />
      ) : (
        <p className={cn("my-2 flex items-center gap-2 font-mono font-bold tracking-tight tabular-nums text-foreground", dot ? "min-h-9 text-2xl" : "text-3xl")}>
          {value}
        </p>
      )}
      {detail && <div className="border-t border-border/50 pt-2 text-xs leading-relaxed text-muted-foreground">{detail}</div>}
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
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", up ? "text-success-ink" : "text-destructive")}>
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
  canConnect = false,
}: {
  initial: FinanceOverview;
  payoutStatus: PayoutStatusKind;
  stripeDashboardUrl: string;
  isStandardPlus: boolean;
  canConnect?: boolean;
}) {
  const [data, setData] = useState<FinanceOverview>(initial);
  const [range, setRange] = useState<FinanceRange>(initial.range);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const appliedRange = useRef<FinanceRange>(initial.range); // the range whose data is actually on screen

  // Keep the chosen range in the URL so a refresh or a shared link shows the same period.
  function syncUrl(value: FinanceRange) {
    const url = new URL(window.location.href);
    url.searchParams.set("range", value);
    window.history.replaceState(window.history.state, "", url);
  }

  async function selectRange(next: FinanceRange) {
    if (next === range) return;
    setRange(next);
    syncUrl(next);
    setLoading(true);
    const id = ++requestId.current;
    try {
      const res = await fetch(`/api/dashboard/finance/overview?range=${next}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (id === requestId.current) {
        setData(body as FinanceOverview);
        appliedRange.current = next;
      }
    } catch (err) {
      if (id === requestId.current) {
        setRange(appliedRange.current);
        syncUrl(appliedRange.current);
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
          <h1 className="font-heading mb-1 text-xl font-semibold tracking-tight text-foreground">Finance</h1>
          <p className="text-sm text-muted-foreground">Paid orders only — refunded orders are already taken out.</p>
          <p className="text-xs text-muted-foreground">Days and months follow your store timezone ({data.timezone}). Change it in Settings.</p>
        </div>
        <div role="radiogroup" aria-label="Date range" className="inline-flex flex-wrap items-center rounded-xl border border-border/80 bg-muted/50 p-1 shadow-2xs backdrop-blur-xs">
          {FINANCE_RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={range === r.value}
              tabIndex={range === r.value ? 0 : -1}
              onKeyDown={(e) => {
                const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                if (!dir) return;
                e.preventDefault();
                const i = FINANCE_RANGES.findIndex((x) => x.value === r.value);
                const nextRange = FINANCE_RANGES[(i + dir + FINANCE_RANGES.length) % FINANCE_RANGES.length];
                void selectRange(nextRange.value);
                (e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[FINANCE_RANGES.indexOf(nextRange)])?.focus();
              }}
              onClick={() => void selectRange(r.value)}
              className={cn(
                "min-h-8 rounded-lg px-3 py-1 text-xs font-semibold transition-all duration-150 motion-reduce:transition-none sm:min-h-7",
                FOCUS_RING,
                range === r.value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* items-start: the Payout tile carries the disclosure line beneath it, so stretching would
          make the other three tiles taller than the Payout tile itself. */}
      <div className={`${ENTER} grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4`} aria-busy={loading}>
        <StatTile
          label="Revenue"
          value={formatMoney(summary.revenue, currency)}
          loading={loading}
          detail={
            summary.refundedCount > 0
              ? `Tax included. After ${formatMoney(summary.refundedAmount, currency)} refunded (${summary.refundedCount} ${summary.refundedCount === 1 ? "order" : "orders"})`
              : range === "ytd"
                ? "Year to date, tax included"
                : `Last ${rangeMeta.label}, tax included`
          }
        />
        <StatTile label="Order Count" value={summary.orderCount.toLocaleString()} loading={loading} detail="Paid orders" />
        <StatTile
          label="Average Order Value"
          value={summary.orderCount > 0 ? formatMoney(summary.averageOrderValue, currency) : "—"}
          loading={loading}
          detail="Revenue ÷ paid orders"
        />
        <StatTile label="Payout Status" value={payout.value} loading={false} detail={payout.detail} dot={payout.dot} />
      </div>

      <div className="-mt-2 flex flex-col gap-1 px-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
          {/* SRS 3.5.3 disclosure: payout cadence is Stripe's (tenant-configurable in Stripe's own
              Express dashboard), NOT an AgroSphere setting. Before Stripe is connected there is no
              Express dashboard to open, so the tile offers the connect action instead (owner only). */}
          <p className="text-xs text-muted-foreground">Payout schedule is managed in your Stripe Express dashboard.</p>
          {payoutStatus === "active" ? (
            <p className="text-xs text-muted-foreground">
              <a
                href={stripeDashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn("inline-flex items-center gap-0.5 rounded-sm font-medium text-primary-ink underline-offset-4 hover:underline", FOCUS_RING)}
              >
                Open Stripe
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </p>
          ) : canConnect ? (
            <p className="text-xs text-muted-foreground">
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- GET route with a side effect (creates the Connect account); next/link would prefetch it */}
              <a href="/api/dashboard/billing/stripe/connect" className={cn("inline-flex min-h-6 items-center rounded-sm font-medium text-primary-ink underline-offset-4 hover:underline", FOCUS_RING)}>
                {payoutStatus === "onboarding_incomplete" ? "Finish Stripe setup" : "Connect Stripe"} →
              </a>
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Ask your store owner to connect Stripe so payouts can start.</p>
          )}
      </div>

      {/* Stripe fee pass-through: what was sold, Stripe's fee (at cost, not ours), what the company keeps. */}
      <section aria-labelledby="after-fees-title" className={`${ENTER} [animation-delay:100ms] flex flex-col gap-2`}>
        <h2 id="after-fees-title" className="text-sm font-semibold text-foreground">
          Your sales after Stripe fees
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-busy={loading}>
          <StatTile label="Gross sales" value={formatMoney(summary.revenue, currency)} loading={loading} detail="What your customers paid, after refunds" />
          <StatTile
            label={
              <span className="inline-flex items-center gap-1">
                Stripe processing fees
                <StripeFeeInfo />
              </span>
            }
            value={formatMoney(summary.stripeFees, currency)}
            loading={loading}
            detail="Stripe's fee, passed on at cost. Not an AgroSphere fee."
          />
          <StatTile label="Net to you" value={formatMoney(summary.netToYou, currency)} loading={loading} detail="Revenue (tax included) minus Stripe fees" />
        </div>
        <p className="text-xs text-muted-foreground">AgroSphere takes no commission on your sales. Your only cost to us is your monthly plan. Stripe charges its fee on the full amount, including tax. If you refund an order, Stripe keeps its fee, so that fee stays with you.</p>
      </section>

      <section className={`${ENTER} [animation-delay:100ms] rounded-xl border border-border/80 bg-card p-4 shadow-xs sm:p-6`} aria-labelledby="revenue-chart-title">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="revenue-chart-title" className="text-base font-semibold">
            Revenue over time
          </h2>
          <div className="flex items-center gap-2">
            {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />}
            {data.hasAnySales && !loading ? <ExportCsvButton csv={revenueCsv(revenueChartData(data.series, currency), range === "ytd" ? "month" : "day", currency)} filename={`revenue-${range}.csv`} label="Export revenue CSV" /> : null}
          </div>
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
        <section className={`${ENTER} [animation-delay:200ms] flex flex-col gap-3`} aria-labelledby="top-products-title">
          <div className="flex flex-wrap items-start justify-between gap-2">
           <div>
            <h2 id="top-products-title" className="text-base font-semibold">
              Top-selling products
            </h2>
            <p className="text-sm text-muted-foreground">By units sold, {rangeMeta.label.toLowerCase()}, compared with the {rangeMeta.comparison}. Product revenue is item sales before discounts, shipping and tax, so it will not add up to the Revenue tile.</p>
           </div>
           {data.topProducts && data.topProducts.length > 0 && !loading ? <ExportCsvButton csv={topProductsCsv(data.topProducts, currency)} filename={`top-products-${range}.csv`} label="Export products CSV" /> : null}
          </div>
          {!loading && data.topProducts && data.topProducts.length > 0 ? (
            <HorizontalBarChart
              data={data.topProducts.map((p) => ({ name: p.name, revenue: toMinor(p.revenue, currency) }))}
              xKey="name"
              series={[{ key: "revenue", label: "Product revenue" }]}
              format={{ kind: "money", currency }}
              heightClass={data.topProducts.length > 8 ? "h-96" : data.topProducts.length > 5 ? "h-80" : "h-56"}
              ariaLabel={`Product revenue for the top ${data.topProducts.length} products, ${rangeMeta.label.toLowerCase()}. The table below has units and trend.`}
            />
          ) : null}
          {/* < sm: compact list (name + units/revenue + trend) so revenue is never scrolled off-screen. */}
          <ul className="flex flex-col divide-y divide-border/60 rounded-xl border border-border/80 bg-card shadow-2xs sm:hidden" aria-busy={loading}>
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
                <li key={p.productId} className="flex items-center justify-between gap-3 p-3 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{p.name}</p>
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                      {p.units.toLocaleString()} {p.units === 1 ? "unit" : "units"} &middot; {formatMoney(p.revenue, currency)}
                    </p>
                  </div>
                  <Trend row={p} />
                </li>
              ))
            )}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs sm:block">
            <Table>
              <TableHeader>
                <TableRow className="h-10 border-b border-border/80 bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Product</TableHead>
                  <TableHead className="px-4 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Units</TableHead>
                  <TableHead className="px-4 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Revenue</TableHead>
                  <TableHead className="px-4 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Trend</TableHead>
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
                    <TableRow key={p.productId} className="h-12 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
                      <TableCell className="max-w-[16rem] truncate px-4 text-sm font-medium text-foreground">{p.name}</TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm tabular-nums text-foreground">{p.units.toLocaleString()}</TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(p.revenue, currency)}</TableCell>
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
