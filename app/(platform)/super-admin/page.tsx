import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { withPlatformContext } from "@/lib/auth-db";
import { PageHeader } from "@/components/shared/PageHeader";
import { TABLE_HEAD_ROW, TABLE_ROW, TABLE_SHELL } from "@/components/shared/table-styles";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PlanTierChart, TrendChart } from "@/components/platform/analytics/Charts";
import { LeaderboardTable } from "@/components/platform/analytics/Leaderboard";
import { ChartSkeleton, FilterLinks, Tile, TileSkeleton, WidgetError } from "@/components/platform/analytics/widgets";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";
import { loadAiUsage, loadDormant, loadGmv, loadLeaderboard, loadCohorts, loadMrr, loadMrrByTier, loadNrr, loadPgvector, loadPlanTiers, loadStatusCounts, loadTrend } from "@/lib/platform-analytics/dashboard";
import { RangeCompareBar } from "@/components/platform/analytics/RangeCompareBar";
import { loadComparison, parseCompare, parsePreset } from "@/lib/platform-analytics/compare";
import { KPI_DEFINITIONS, arrFromMrr, periodDelta } from "@/lib/platform-analytics/kpis";
import { ANALYTICS_WINDOWS, LEADERBOARD_METRICS, WINDOW_LABELS, formatBytes, formatMinor, parseMetric, parseWindow } from "@/lib/platform-analytics/shared";

// Module 13.2 - Super Admin landing dashboard (SRS 2.4.1 / 2.4.2). The role gate is enforced server-side here AND by the platform
// layout; each widget loads in its own Suspense + try/catch boundary so one failure never blanks the page.
export const dynamic = "force-dynamic";

type SP = Promise<{ trend?: string; lb?: string; win?: string; range?: string; cmp?: string }>;
const trendLabels: Record<string, string> = { "7d": "7 days", "30d": "30 days", "90d": "90 days", all: "All time" };

async function Safe({ title, href, className, render }: { title: string; href: string; className?: string; render: () => Promise<ReactNode> }) {
  let out: ReactNode;
  try {
    out = await render();
  } catch {
    return <WidgetError title={title} retryHref={href} className={className} />;
  }
  return <>{out}</>;
}

function joinMoney(rows: { currency: string; v: number }[]): string {
  return rows.map((r) => formatMinor(r.v, r.currency)).join(" + ") || formatMinor(0, "USD");
}
function trendText(c: number, p: number): string {
  const d = periodDelta(c, p);
  if (d.basis === "no_data") return "No comparison available";
  if (d.pct === null) return d.abs === 0 ? "No activity in either period" : "New: no activity in the prior 30 days";
  // A tiny prior base makes a huge percentage that reads as a bug: cap the label, keep the exact figure out of the headline.
  if (Math.abs(d.pct) >= 1000) return `${d.pct > 0 ? "Over +1,000%" : "Down over 1,000%"} vs prior 30 days (small prior base)`;
  return `${d.pct > 0 ? "+" : ""}${d.pct.toLocaleString("en-US")}% vs prior 30 days`;
}

async function InviteFailedNotice() {
  const n = await withPlatformContext((tx) => tx.tenant.count({ where: { inviteEmailFailedAt: { not: null }, status: "active", deletedAt: null } })).catch(() => 0);
  if (n === 0) return null;
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-foreground">
      <span>{n} approved {n === 1 ? "store has" : "stores have"} an owner who never received the invite email.</span>
      <Link href="/super-admin/tenants?filter=invite_failed" className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">Review and resend</Link>
    </p>
  );
}

export default async function SuperAdminPage({ searchParams }: { searchParams: SP }) {
  await guardSettingsPage(["platform_owner", "platform_staff"]);
  const sp = await searchParams;
  const trendWin = parseWindow(sp.trend);
  const lbMetric = parseMetric(sp.lb);
  const lbWin = parseWindow(sp.win);
  const rangePreset = parsePreset(sp.range);
  const cmpMode = parseCompare(sp.cmp);
  const href = (o: Record<string, string>) => `/super-admin?${new URLSearchParams({ trend: trendWin, lb: lbMetric, win: lbWin, range: rangePreset, cmp: cmpMode, ...o }).toString()}`;
  const self = href({});

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <PageHeader title="Platform analytics" description="Cross-tenant health, revenue and usage. Demo tenants are excluded from revenue figures." />
      <Suspense fallback={null}><InviteFailedNotice /></Suspense>

      <section aria-label="Tenant status and dormant tenants" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Suspense fallback={<><TileSkeleton /><TileSkeleton /><TileSkeleton /></>}>
          <Safe
            title="Tenant status"
            href={self}
            className="md:col-span-2 lg:col-span-3"
            render={async () => {
              const s = await loadStatusCounts();
              return (
                <>
                  <Tile
                    title="Active tenants"
                    value={s.active}
                    href="/super-admin/tenants?status=active"
                    badge={<span className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-foreground"><span className="size-1.5 rounded-full bg-success" aria-hidden="true" />Live</span>}
                    sub="Approved stores currently serving customers"
                  />
                  <Tile
                    title="Pending tenants"
                    value={s.pending}
                    href="/super-admin/tenants?status=pending"
                    badge={<span className="inline-flex items-center gap-1.5 rounded-full border border-warning/50 bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-foreground"><span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />Queue</span>}
                    sub="Applications awaiting manual review"
                  />
                  <Tile
                    title="Suspended tenants"
                    value={s.suspended}
                    href="/super-admin/tenants?status=suspended"
                    badge={<span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Paused</span>}
                    sub="Temporarily paused for billing or policy"
                  />
                </>
              );
            }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="Dormant tenants"
            href={self}
            render={async () => {
              const d = await loadDormant();
              return (
                <Tile
                  title="Dormant tenants"
                  definition={KPI_DEFINITIONS.dormant.definition}
                  value={d.count}
                  href="/super-admin/tenants?filter=dormant"
                  badge={<Badge variant="outline">Fraud/abuse signal</Badge>}
                  sub={`Active, Stripe-onboarded, fewer than ${d.threshold} orders or no dashboard login in ${d.windowDays} days`}
                />
              );
            }}
          />
        </Suspense>
      </section>

      <section aria-label="Revenue and usage" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="Platform GMV"
            href={self}
            render={async () => {
              const g = await loadGmv();
              const cur = g.reduce((s, r) => s + r.currentMinor, 0);
              const prior = g.reduce((s, r) => s + r.priorMinor, 0);
              return (
                <Tile
                  title="GMV (last 30 days)"
                  definition={KPI_DEFINITIONS.gmv.definition}
                  value={joinMoney(g.map((r) => ({ currency: r.currency, v: r.currentMinor })))}
                  sub={
                    <>
                      {g.length <= 1 ? trendText(cur, prior) : "Per currency, not converted"}
                      <br />
                      Lifetime {joinMoney(g.map((r) => ({ currency: r.currency, v: r.lifetimeMinor })))}
                    </>
                  }
                />
              );
            }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="Platform MRR"
            href={self}
            render={async () => { const mrr = await loadMrr(); return <Tile title="MRR" definition={`${KPI_DEFINITIONS.mrr.definition} ${KPI_DEFINITIONS.mrr.population}`} value={formatMinor(mrr, "USD")} href="/super-admin/billing" linkLabel="View billing" sub={<>ARR {formatMinor(arrFromMrr(mrr), "USD")} (MRR x 12)<br />Active, non-demo tenants at their effective price</>} />; }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="Revenue per plan"
            href={self}
            render={async () => {
              const tiers = await loadMrrByTier();
              return (
                <Tile
                  title="Revenue per plan (MRR)"
                  definition={KPI_DEFINITIONS.revenue_per_plan.definition}
                  value={formatMinor(tiers.reduce((s, t) => s + t.mrrMinor, 0), "USD")}
                  sub={<>{tiers.map((t) => `${t.tier} ${formatMinor(t.mrrMinor, "USD")} (${t.activeSubscriptions})`).join(" | ")}</>}
                />
              );
            }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="Retention"
            href={self}
            render={async () => {
              const [n, cohorts] = await Promise.all([loadNrr(), loadCohorts()]);
              const recent = cohorts.slice(-3);
              return (
                <Tile
                  title="Net revenue retention (30d)"
                  definition={`${KPI_DEFINITIONS.net_revenue_retention.definition} ${KPI_DEFINITIONS.cohort_retention.definition}`}
                  value={n.nrrPct === null ? "Collecting history" : `${n.nrrPct}%`}
                  sub={
                    <>
                      {n.nrrPct === null ? "Needs two daily MRR snapshots." : `Gross retention ${n.grossRetentionPct}%${n.sinceFirstSnapshot ? ` | history since ${n.baseDay}` : ""}`}
                      <br />
                      {recent.length ? `Cohorts still active: ${recent.map((c) => `${c.cohort} ${c.retainedPct}% of ${c.size}`).join(", ")}` : "No signup cohorts yet"}
                    </>
                  }
                />
              );
            }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="AI usage"
            href={self}
            render={async () => {
              const { summary: a, today } = await loadAiUsage();
              const usd = a.spend.find((s) => s.vendor === "openai")?.amount ?? 0;
              const cr = a.spend.find((s) => s.vendor === "kindwise")?.amount ?? 0;
              return (
                <Tile
                  title="AI usage (Business, 30d)"
                  value={(a.chatMessages + a.diagnoses).toLocaleString("en-US")}
                  sub={
                    <>
                      {a.chatMessages.toLocaleString("en-US")} chat + {a.diagnoses.toLocaleString("en-US")} diagnoses
                      <br />
                      OpenAI ${usd.toFixed(2)} | Kindwise {cr.toFixed(0)} credits
                      {today ? <><br />Today so far ${today.openaiUsd.toFixed(2)}</> : null}
                    </>
                  }
                />
              );
            }}
          />
        </Suspense>
        <Suspense fallback={<TileSkeleton />}>
          <Safe
            title="pgvector size"
            href={self}
            render={async () => {
              const { size, trend } = await loadPgvector();
              const known = trend.filter((t) => t.bytes !== null);
              const delta = known.length > 1 ? known[known.length - 1].bytes! - known[0].bytes! : null;
              return (
                <Tile
                  title="pgvector storage"
                  value={formatBytes(size.totalBytes)}
                  sub={
                    <>
                      ~{size.approxRows.toLocaleString("en-US")} chunks, index {formatBytes(size.indexBytes)}
                      <br />
                      {delta === null ? "Trend builds hourly" : `${delta >= 0 ? "+" : "-"}${formatBytes(Math.abs(delta))} over ${known.length} snapshots`}
                    </>
                  }
                />
              );
            }}
          />
        </Suspense>
      </section>

      <section aria-label="Range comparison" className="flex min-w-0 max-w-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">Range comparison</h2>
            <p className="text-xs text-muted-foreground">Compare key platform totals across time windows.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <RangeCompareBar preset={rangePreset} compare={cmpMode} />
            <a href={`/api/super-admin/analytics/export?range=${rangePreset}&cmp=${cmpMode}`} className="inline-flex min-h-11 w-fit items-center rounded-md border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Export CSV</a>
          </div>
        </div>
        <Suspense key={`${rangePreset}-${cmpMode}`} fallback={<div className="min-h-72 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-busy="true" />}>
          <Safe
            title="Range comparison"
            href={self}
            render={async () => {
              const c = await loadComparison(rangePreset, cmpMode);
              const money = (r: (typeof c.rows)[number], v: number) => (r.currency ? formatMinor(v, r.currency) : v.toLocaleString("en-US"));
              return (
                <div className="flex min-h-72 flex-col gap-2.5">
                  <p className="text-xs text-muted-foreground">
                    {c.range.from} to {c.range.to} (UTC days){c.partial ? ", today is still in progress" : ""}
                    {c.compare ? ` | compared with ${c.compare.from} to ${c.compare.to}` : ""}
                  </p>
                  <div className={TABLE_SHELL}>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className={TABLE_HEAD_ROW}>
                          <th className="px-3 py-2 text-start">Metric</th>
                          <th className="px-3 py-2 text-end">Current</th>
                          {c.compare ? <th className="px-3 py-2 text-end">Comparison</th> : null}
                          {c.compare ? <th className="px-3 py-2 text-end">Change</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {c.rows.map((r) => (
                          <tr key={r.key} className={TABLE_ROW}>
                            <td className="px-3 py-2 text-start font-medium">{r.label}</td>
                            <td className="px-3 py-2 text-end tabular-nums">{money(r, r.current)}</td>
                            {c.compare ? <td className="px-3 py-2 text-end tabular-nums text-muted-foreground">{r.previous === null ? "-" : money(r, r.previous)}</td> : null}
                            {c.compare ? (
                              <td className="px-3 py-2 text-end tabular-nums">
                                {!r.delta ? (
                                  "-"
                                ) : r.delta.pct === null ? (
                                  <span className="text-xs text-muted-foreground">{r.delta.abs === 0 ? "No change" : "New (no prior activity)"}</span>
                                ) : (
                                  <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${r.delta.pct > 0 ? "border-success/40 bg-success/15 text-foreground" : r.delta.pct < 0 ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-border bg-muted text-muted-foreground"}`}>
                                    {r.delta.pct > 0 ? "+" : ""}{r.delta.pct}%
                                  </span>
                                )}
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            }}
          />
        </Suspense>
      </section>

      <section aria-label="Distribution and trend" className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <Suspense fallback={<ChartSkeleton className="lg:col-span-2" />}>
          <Safe
            title="Plan distribution"
            href={self}
            className="lg:col-span-2"
            render={async () => {
              const p = await loadPlanTiers();
              return (
                <Card className="rounded-xl border-border/80 shadow-2xs lg:col-span-2">
                  <CardHeader className="border-b border-border/60 pb-3">
                    <CardTitle><h2 className="font-heading text-base font-semibold">Tenants by plan</h2></CardTitle>
                    <p className="text-xs text-muted-foreground">Active subscription distribution across plan tiers.</p>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <PlanTierChart data={[{ tier: "Startup", count: p.startup }, { tier: "Standard", count: p.standard }, { tier: "Business", count: p.business }]} />
                  </CardContent>
                </Card>
              );
            }}
          />
        </Suspense>
        <Card className="rounded-xl border-border/80 shadow-2xs lg:col-span-2">
          <CardHeader className="flex flex-col gap-2 border-b border-border/60 pb-3 md:flex-row md:items-center md:justify-between">
            <div>
              <CardTitle><h2 className="font-heading text-base font-semibold">Signups, plan changes and churn</h2></CardTitle>
              <p className="text-xs text-muted-foreground">Lifecycle movement across the selected window.</p>
            </div>
            <FilterLinks label="Trend range" activeKey={trendWin} items={ANALYTICS_WINDOWS.map((w) => ({ key: w, label: trendLabels[w], href: href({ trend: w }) }))} />
          </CardHeader>
          <CardContent className="pt-4">
            <Suspense key={trendWin} fallback={<div className="h-72 w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none" aria-busy="true" />}>
              <Safe
                title="Trend"
                href={self}
                render={async () => {
                  const t = await loadTrend(trendWin);
                  return (
                    <>
                      <TrendChart points={t.points} unit={t.unit} />
                      {t.points.some((p) => p.partial) ? <p className="mt-2 text-xs text-muted-foreground">The latest {t.unit} is still in progress (UTC) and will grow. {KPI_DEFINITIONS.churn.definition}</p> : null}
                    </>
                  );
                }}
              />
            </Suspense>
          </CardContent>
        </Card>
      </section>

      <section aria-label="Tenant leaderboards" className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <h2 className="font-heading text-lg font-semibold">Tenant leaderboards</h2>
          <div className="flex flex-wrap gap-3">
            <FilterLinks
              label="Leaderboard metric"
              activeKey={lbMetric}
              items={LEADERBOARD_METRICS.map((m) => ({ key: m, label: m === "revenue" ? "Revenue" : m === "orders" ? "Order volume" : "AI usage", href: href({ lb: m }) }))}
            />
            <FilterLinks label="Leaderboard window" activeKey={lbWin} items={ANALYTICS_WINDOWS.map((w) => ({ key: w, label: WINDOW_LABELS[w], href: href({ win: w }) }))} />
          </div>
        </div>
        <Suspense key={`${lbMetric}-${lbWin}`} fallback={<ChartSkeleton h="h-72" />}>
          <Safe title="Leaderboard" href={self} render={async () => <LeaderboardTable metric={lbMetric} rows={await loadLeaderboard(lbMetric, lbWin)} />} />
        </Suspense>
        {lbMetric === "revenue" ? <p className="text-xs text-muted-foreground">Revenue is ranked in USD only; no currency conversion is applied.</p> : null}
      </section>
    </div>
  );
}

export const metadata = { title: "Platform overview | AgroSphere" };
