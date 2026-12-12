import { createElement } from "react";
import Link from "next/link";
import { Bot, CheckCircle2, Circle, CircleDollarSign, Heart, PackageOpen, ShieldAlert, ScanSearch, ShoppingCart, type LucideIcon } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Card } from "@/components/ui/card";
import { getAiCostUsageForTenant } from "@/lib/ai/cost-budget";
import { byokEnforced } from "@/lib/ai/keys";
import { buildOverview } from "@/lib/ai/byok/overview";
import { formatUsdMicro } from "@/lib/ai/byok/format";
import { prisma } from "@/lib/prisma";
import {
  getDemandCounts,
  getLiveSetupItems,
  getLowStockCount,
  getOpenDisputeCount,
  getPendingOrdersCount,
  getRecentDiagnoses,
  getRevenueWidget,
  type LiveSetupItem,
} from "@/lib/dashboard-home/widgets";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { getRevenueTrend } from "@/lib/dashboard-home/panels";
import { attempt, BIG_NUMBER, formatCount, formatDay, LINK_FOCUS, WidgetCard, WidgetError, WIDGET_HEIGHT } from "./shell";
import { cn } from "@/lib/utils";
import { KpiCard } from "@/components/dashboard/ui/KpiCard";
import { formatValue, toMinor } from "@/lib/dashboard/chart-math";

// Module 12.6 - each widget is an async server component that catches its OWN failure and renders
// a WidgetError card, so one failing query never fails the page. Wrap each in <Suspense> with a
// WidgetSkeleton of the same fixed height.

export function RevenueView({ revenueMinor, previousMinor, currency, orderCount, sparkValues }: { revenueMinor: number; previousMinor: number | null; currency: string; orderCount: number; sparkValues?: number[] }) {
  const fmt = { kind: "money", currency } as const;
  return (
    <KpiCard
      label="Revenue this month"
      icon={<CircleDollarSign />}
      value={revenueMinor}
      format={fmt}
      delta={{ current: revenueMinor, previous: previousMinor, periodLabel: "vs same days last month" }}
      footnote={`${formatCount(orderCount)} ${orderCount === 1 ? "paid order" : "paid orders"}`}
      sparkline={sparkValues && sparkValues.length > 1 ? { values: sparkValues, label: `Revenue per day, last ${sparkValues.length} days, from ${formatValue(Math.min(...sparkValues), fmt)} to ${formatValue(Math.max(...sparkValues), fmt)}` } : undefined}
      definition={{ text: "Sum of paid orders (total minus refunds, minus disputed amounts you lost), counted by the day the order was placed in your store time zone. Pending, failed, cancelled and refunded orders are excluded. The change compares with the same number of days last month.", range: "1st of this month up to today (partial), your store time zone" }}
      href="/dashboard/finance"
      linkLabel="Open Finance"
    />
  );
}

export async function RevenueWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getRevenueWidget(tenantId));
  if (!r.ok) return <WidgetError title="Revenue this month" />;
  // The sparkline reuses the request-cached 30d Finance series; if it fails the KPI still renders without it.
  const trend = await attempt(() => getRevenueTrend(tenantId));
  const spark = trend.ok && trend.value.hasAnySales ? trend.value.series.slice(-14).map((p) => toMinor(p.revenue, trend.value.currency)) : undefined;
  return <RevenueView {...r.value} sparkValues={spark} />;
}

export function CountView({ title, count, href, linkLabel, hint, tone, icon }: { title: string; count: number; href: string; linkLabel: string; hint: string; tone?: "default" | "destructive"; icon?: LucideIcon }) {
  return (
    <KpiCard
      label={title}
      icon={icon ? createElement(icon) : undefined}
      value={count}
      format={{ kind: "number" }}
      tone={tone}
      footnote={count === 0 ? hint : "Needs attention"}
      href={href}
      linkLabel={linkLabel}
      countUp={false}
    />
  );
}

export async function PendingOrdersWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getPendingOrdersCount(tenantId));
  if (!r.ok) return <WidgetError title="Open orders" />;
  return <CountView title="Open orders" count={r.value} href="/dashboard/orders" linkLabel="View orders" hint="Nothing waiting" icon={ShoppingCart} />;
}

export async function LowStockWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getLowStockCount(tenantId));
  if (!r.ok) return <WidgetError title="Low-stock products" />;
  return <CountView title="Low-stock products" count={r.value} href="/dashboard/products?stock=low_stock" linkLabel="View products" hint="All above threshold" icon={PackageOpen} />;
}

export async function DisputesWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getOpenDisputeCount(tenantId));
  if (!r.ok) return <WidgetError title="Open disputes" />;
  return <CountView title="Open disputes" count={r.value} href="/dashboard/finance" linkLabel="View disputes" hint="No open disputes" tone={r.value > 0 ? "destructive" : "default"} icon={ShieldAlert} />;
}

export function DiagnosesView({ rows, timezone }: { rows: { id: string; createdAt: string; status: string; disease: string | null; belowThreshold: boolean }[]; timezone?: string }) {
  return (
    <WidgetCard title="Recent diagnosis requests" href="/dashboard/ai/diagnosis-log" linkLabel="Open the diagnosis log" icon={ScanSearch}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No diagnoses yet. Farmers can start one from your storefront at /diagnose.</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href="/dashboard/ai/diagnosis-log" className={cn("flex min-h-11 items-center justify-between gap-2 text-sm", LINK_FOCUS)}>
                <span className="truncate">{r.status === "complete" ? (r.belowThreshold ? "Low confidence" : (r.disease ?? "Diagnosed")) : r.status === "failed" ? "Failed" : "Processing"}</span>
                <time dateTime={r.createdAt} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatDay(r.createdAt, timezone)}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  );
}

export async function DiagnosesWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getRecentDiagnoses(tenantId, 5));
  if (!r.ok) return <WidgetError title="Recent diagnosis requests" />;
  const timezone = await getTenantTimezone(tenantId).catch(() => "UTC");
  return <DiagnosesView rows={r.value} timezone={timezone} />;
}

export function AiUsageView({ used, cap, available }: { used: number; cap: number; available: boolean }) {
  const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number.isFinite(v) ? v : 0);
  const percent = cap > 0 && Number.isFinite(used) && Number.isFinite(cap) ? Math.min(100, Math.max(0, Math.round((used / cap) * 100))) : 0;
  return (
    <WidgetCard title="AI usage today" href="/dashboard/ai/settings" linkLabel="Open AI settings" icon={Bot}>
      {available ? (
        <>
          <p className={BIG_NUMBER}>
            {usd(used)} <span className="text-base font-normal text-muted-foreground">of {usd(cap)}</span>
          </p>
          <Progress value={percent} aria-label={`AI daily cost cap, ${percent}% used`} />
          <p className="text-xs text-muted-foreground">Daily cap, resets at 00:00 UTC</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Usage is temporarily unavailable.</p>
      )}
    </WidgetCard>
  );
}

// AI BYOK (R-32): with AI_BYOK_ENFORCED on, a company sees ONLY ledger numbers (provider-reported tokens x price table); the old widget
// that showed the platform's dollar cap is kept only while the flag is off and for the demo tenant, whose UI must stay as it was.
export function AiLedgerUsageView({ calls, tokens, costLabel, trialLine, unmeasured }: { calls: number; tokens: number; costLabel: string | null; trialLine: string | null; unmeasured: number }) {
  return (
    <WidgetCard title="AI usage today" href="/dashboard/ai/settings" linkLabel="Open AI settings" icon={Bot}>
      {trialLine ? (
        <p className="text-sm">{trialLine}</p>
      ) : calls === 0 ? (
        <p className="text-sm text-muted-foreground">No AI usage yet</p>
      ) : (
        <>
          <p className={BIG_NUMBER}>
            {formatCount(calls)} <span className="text-base font-normal text-muted-foreground">{calls === 1 ? "call" : "calls"} today</span>
          </p>
          <p className="text-sm text-muted-foreground">{formatCount(tokens)} tokens{costLabel ? `, calculated cost ${costLabel}` : ""}</p>
          {unmeasured > 0 && <p className="text-xs text-muted-foreground">{unmeasured} not measured, shown separately</p>}
          <p className="text-xs text-muted-foreground">Calculated from provider-reported tokens x price table</p>
        </>
      )}
    </WidgetCard>
  );
}

export async function AiUsageWidget({ tenantId }: { tenantId: string }) {
  const legacy = async () => {
    const r = await attempt(() => getAiCostUsageForTenant(tenantId));
    if (!r.ok) return <WidgetError title="AI usage today" />;
    return <AiUsageView {...r.value} />;
  };
  if (!byokEnforced()) return legacy();
  const demo = await attempt(async () => (await prisma.tenant.findUnique({ where: { id: tenantId }, select: { isDemo: true } }))?.isDemo === true);
  if (!demo.ok || demo.value) return legacy();
  const r = await attempt(() => buildOverview(tenantId, false));
  if (!r.ok) return <WidgetError title="AI usage today" />;
  const o = r.value;
  const trialLine = o.trial ? `${o.trial.weeklyUsed} of ${o.trial.weeklyLimit} free messages this week, resets Monday 00:00 UTC` : null;
  return <AiLedgerUsageView calls={o.usage.today.calls} tokens={o.usage.today.inputTokens + o.usage.today.outputTokens} costLabel={o.showCost ? formatUsdMicro(o.usage.today.costMicro) : null} trialLine={trialLine} unmeasured={o.usage.today.unmeasuredCalls} />;
}

export function SetupChecklistView({ items }: { items: LiveSetupItem[] }) {
  // Entire card disappears once all done (no trophy state).
  if (items.every((i) => i.done)) return null;
  const done = items.filter((i) => i.done).length;
  return (
    <Card className="gap-3 rounded-xl border border-border/80 bg-card/90 p-4.5 shadow-2xs sm:col-span-2 sm:p-5 lg:col-span-1" role="group" aria-label="Setup checklist">
      <div className="flex min-h-8 items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Finish setting up your store</h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          {done} of {items.length} done
        </span>
      </div>
      <Progress value={Math.round((done / items.length) * 100)} aria-label={`Setup progress, ${done} of ${items.length} done`} />
      <ul className="flex flex-col divide-y">
        {items.map((i) => (
          <li key={i.key}>
            {i.done ? (
              <p className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 shrink-0 text-success-ink" aria-hidden="true" />
                <span className="line-through">{i.label}</span>
                <span className="sr-only">(done)</span>
              </p>
            ) : (
              <Link href={i.href} className={cn("flex min-h-11 items-center gap-2 text-sm font-medium text-foreground hover:text-primary-ink", LINK_FOCUS)}>
                <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {i.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export async function SetupChecklistWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getLiveSetupItems(tenantId));
  if (!r.ok) return null; // non-essential nudge: fail closed silently rather than show an error on every login
  return <SetupChecklistView items={r.value} />;
}

export function DemandView({ data, showStockWatch }: { data: { wishlist: number; stockWatch: number | null }; showStockWatch: boolean }) {
  return (
    <WidgetCard title="Customer demand" href="/dashboard/products" linkLabel="Open products" icon={Heart}>
      {data.wishlist === 0 && !(showStockWatch && (data.stockWatch ?? 0) > 0) ? (
        <p className="text-sm text-muted-foreground">No wishlist saves yet. Customers can save products from your storefront.</p>
      ) : (
        <dl className="grid grid-cols-2 gap-2">
          <div>
            <dt className="text-xs text-muted-foreground">Wishlist saves</dt>
            <dd className={BIG_NUMBER}>{formatCount(data.wishlist)}</dd>
          </div>
          {showStockWatch ? (
            <div>
              <dt className="text-xs text-muted-foreground">Back-in-stock watchers</dt>
              <dd className={BIG_NUMBER}>{formatCount(data.stockWatch ?? 0)}</dd>
            </div>
          ) : null}
        </dl>
      )}
    </WidgetCard>
  );
}

export async function DemandWidget({ tenantId, standardPlus }: { tenantId: string; standardPlus: boolean }) {
  const r = await attempt(() => getDemandCounts(tenantId, standardPlus));
  if (!r.ok) return <WidgetError title="Customer demand" />;
  return <DemandView data={r.value} showStockWatch={standardPlus} />;
}

export { WIDGET_HEIGHT };
