import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, Minus, PackageOpen, Plus, ShoppingCart, TrendingUp, UserPlus, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OrderStatusBadge } from "@/components/dashboard/orders/OrderStatusBadge";
import { formatOrderNumber } from "@/lib/orders/transitions";
import { getLowStockCount, getOpenDisputeCount, getPendingOrdersCount } from "@/lib/dashboard-home/widgets";
import { getLowStockProducts, getRecentOrders, getRevenueTrend, greetingFor, halfOverHalfChange, type LowStockRow, type RecentOrderRow, type RevenueTrend } from "@/lib/dashboard-home/panels";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { cn } from "@/lib/utils";
import { attempt, formatCount, formatDay, LINK_FOCUS, WidgetCard, WidgetError } from "./shell";
import { HomeRevenueChart } from "./HomeRevenueChart";
import { Sparkline } from "@/components/dashboard/charts/Sparkline";

// Dashboard Home panels (redesign). Presentation over EXISTING data: lib/dashboard-home/panels.ts
// re-uses the Finance 30d series, the Orders table and the low-stock predicate. Each async widget
// catches its own failure (WidgetError) so one bad query never fails the page; each View is a pure
// component so every state (empty / populated) can be rendered in tests without a database.

const money = (n: number, currency: string) => {
  const v = Number.isFinite(n) ? n : 0;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
};

/** Direction is carried by an arrow icon AND words, never by colour alone. */
export function TrendDelta({ percent }: { percent: number | null }) {
  if (percent === null || !Number.isFinite(percent)) {
    return (
      <Badge variant="outline" className="gap-1 text-muted-foreground">
        <Minus aria-hidden="true" />
        No prior period
      </Badge>
    );
  }
  const up = percent > 0;
  const flat = percent === 0;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <Badge variant="outline" title={flat ? undefined : `${up ? "Up" : "Down"} ${formatCount(Math.abs(percent))}%`} className={cn("gap-1 tabular-nums", flat ? "text-muted-foreground" : up ? "text-success-ink" : "text-destructive")}>
      <Icon aria-hidden="true" />
      {flat ? "No change" : `${up ? "Up" : "Down"} ${Math.abs(percent) > 999 ? ">999" : formatCount(Math.abs(percent))}%`}
    </Badge>
  );
}

export function HomeHero({ name, storeName, greeting, summary, actions }: { name: string | null; storeName: string; greeting: string; summary: string; actions?: ReactNode }) {
  return (
    <section aria-label="Today at a glance" className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-sm font-medium text-primary-ink">{storeName}</p>
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground text-balance [overflow-wrap:anywhere] sm:text-3xl">
          {`${greeting}${name ? `, ${name}` : ""}.`}
        </h1>
        <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">{summary}</p>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </section>
  );
}

/** One-line "today" summary built only from numbers the KPI widgets already query. */
export function buildTodaySummary(p: { pendingOrders: number | null; lowStock: number | null; disputes: number | null }): string {
  const bits: string[] = [];
  if (p.pendingOrders !== null) bits.push(p.pendingOrders === 0 ? "no orders waiting on you" : `${formatCount(p.pendingOrders)} ${p.pendingOrders === 1 ? "order needs" : "orders need"} attention`);
  if (p.lowStock !== null && p.lowStock > 0) bits.push(`${formatCount(p.lowStock)} ${p.lowStock === 1 ? "product is" : "products are"} low on stock`);
  if (p.disputes !== null && p.disputes > 0) bits.push(`${formatCount(p.disputes)} open ${p.disputes === 1 ? "dispute" : "disputes"}`);
  if (bits.length === 0) return "Here is how your store is doing.";
  return `Today: ${bits.join(", ")}.`;
}

// ---- revenue trend (chart + sparkline + table fallback) ---------------------------------------------------

/** Compact sparkline of the last 14 days, with a text alternative stating the range. */
export function RevenueSpark({ trend }: { trend: RevenueTrend }) {
  const last = trend.series.slice(-14).map((p) => p.revenue);
  if (last.length < 2) return null;
  const label = `Revenue per day over the last ${last.length} days, from ${money(Math.min(...last), trend.currency)} to ${money(Math.max(...last), trend.currency)}`;
  return <Sparkline values={last} label={label} />;
}

export function RevenueTrendView({ trend }: { trend: RevenueTrend }) {
  const delta = halfOverHalfChange(trend.series);
  return (
    <WidgetCard title="Revenue, last 30 days" href="/dashboard/finance" linkLabel="Open Finance" icon={TrendingUp} className="sm:col-span-2 lg:col-span-2">
      {!trend.hasAnySales ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4">
          <p className="text-sm font-medium text-foreground">No sales yet</p>
          <p className="max-w-md text-sm text-muted-foreground">Once your first paid order arrives, daily revenue appears here. Publishing a product is the quickest way to get there.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="flex flex-col gap-1">
              <p className="font-heading text-3xl font-semibold tracking-tight tabular-nums text-foreground">{money(trend.total, trend.currency)}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {formatCount(trend.orderCount)} {trend.orderCount === 1 ? "paid order" : "paid orders"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <TrendDelta percent={delta} />
              <p className="text-xs text-muted-foreground">full days only, second half vs first half</p>
            </div>
          </div>
          <HomeRevenueChart series={trend.series} currency={trend.currency} />
        </>
      )}
    </WidgetCard>
  );
}

export async function RevenueTrendWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getRevenueTrend(tenantId));
  if (!r.ok) return <WidgetError title="Revenue, last 30 days" />;
  return <RevenueTrendView trend={r.value} />;
}

// ---- recent orders -----------------------------------------------------------------------------------------

export function RecentOrdersView({ rows, timezone }: { rows: RecentOrderRow[]; timezone?: string }) {
  return (
    <WidgetCard title="Recent orders" href="/dashboard/orders" linkLabel="Open the orders list" icon={ShoppingCart} className="sm:col-span-2 lg:col-span-2">
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-2 py-4">
          <p className="text-sm font-medium text-foreground">No orders yet</p>
          <p className="max-w-md text-sm text-muted-foreground">New farmer orders show up here as soon as they are placed.</p>
          <Link href="/dashboard/orders" className={cn("inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary-ink hover:underline", LINK_FOCUS)}>
            Go to orders <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="-mx-2 overflow-x-auto">
          <Table>
            <caption className="sr-only">Your most recent orders</caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Order</TableHead>
                <TableHead scope="col" className="hidden sm:table-cell">Customer</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/dashboard/orders/${r.id}`} className={cn("inline-flex min-h-11 flex-col justify-center font-medium text-foreground hover:underline", LINK_FOCUS)}>
                      <span className="font-mono text-xs">{formatOrderNumber(r.id)}</span>
                      <time dateTime={r.createdAt} className="text-xs font-normal text-muted-foreground">
                        {formatDay(r.createdAt, timezone)}
                      </time>
                    </Link>
                  </TableCell>
                  <TableCell className="hidden max-w-40 truncate sm:table-cell">{r.customerName}</TableCell>
                  <TableCell>
                    <OrderStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.total, r.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </WidgetCard>
  );
}

export async function RecentOrdersWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getRecentOrders(tenantId));
  if (!r.ok) return <WidgetError title="Recent orders" />;
  const timezone = await getTenantTimezone(tenantId).catch(() => "UTC");
  return <RecentOrdersView rows={r.value} timezone={timezone} />;
}

// ---- low stock list ------------------------------------------------------------------------------------------

export function LowStockListView({ rows }: { rows: LowStockRow[] }) {
  return (
    <WidgetCard title="Needs restocking" href="/dashboard/products?stock=low_stock" linkLabel="Open low-stock products" icon={PackageOpen}>
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
          <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-success/10 text-success-ink ring-1 ring-inset ring-success/20"><CheckCircle2 className="size-5" /></span>
          <p className="max-w-[16rem] text-sm text-muted-foreground">Every product is above its low-stock threshold.</p>
        </div>
      ) : (
        <ul className="-mx-2 flex flex-col divide-y">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/dashboard/products/${r.id}`} className={cn("flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 text-sm transition-[background-color,box-shadow] duration-150 hover:bg-primary-ink/[0.045] hover:shadow-[inset_3px_0_0_var(--primary-ink)] motion-reduce:transition-none", LINK_FOCUS)}>
                <span className="min-w-0 truncate font-medium text-foreground">{r.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-warning-ink">
                  {r.stock === 0 ? "Out of stock" : `${formatCount(r.stock)} left`}
                  <span className="text-muted-foreground"> (alert at {formatCount(r.threshold)})</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  );
}

export async function LowStockListWidget({ tenantId }: { tenantId: string }) {
  const r = await attempt(() => getLowStockProducts(tenantId));
  if (!r.ok) return <WidgetError title="Needs restocking" />;
  return <LowStockListView rows={r.value} />;
}

// ---- quick actions ---------------------------------------------------------------------------------------------

export interface QuickAction {
  key: string;
  href: string;
  label: string;
  icon: LucideIcon;
}

export function QuickActionsBar({ actions }: { actions: QuickAction[] }) {
  if (actions.length === 0) return null;
  return (
    <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Link
          key={a.key}
          href={a.href}
          className={cn(
            "inline-flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium text-foreground shadow-xs transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none hover:bg-muted hover:shadow-sm sm:min-h-9",
            LINK_FOCUS,
          )}
        >
          <a.icon className="size-4 text-primary-ink" aria-hidden="true" />
          {a.label}
        </Link>
      ))}
    </nav>
  );
}

/** `nav` is the NavSectionKey that must be visible for the role/plan before the action is offered. */
export const QUICK_ACTION_DEFS: { key: string; nav: string; href: string; label: string; icon: LucideIcon }[] = [
  { key: "add-product", nav: "products", href: "/dashboard/products/new", label: "Add product", icon: Plus },
  { key: "orders", nav: "orders", href: "/dashboard/orders", label: "Review orders", icon: ShoppingCart },
  { key: "staff", nav: "staff", href: "/dashboard/staff", label: "Invite staff", icon: UserPlus },
];

/** Streams the hero: counts reuse the KPI widgets' own source queries; a failing count is simply left out of the sentence. */
export async function HomeHeroWidget({
  tenantId,
  name,
  storeName,
  timezone,
  show,
  actions,
}: {
  tenantId: string;
  name: string | null;
  storeName: string;
  timezone: string;
  show: { pending: boolean; lowStock: boolean; disputes: boolean };
  actions?: ReactNode;
}) {
  const [p, l, d] = await Promise.all([
    show.pending ? attempt(() => getPendingOrdersCount(tenantId)) : null,
    show.lowStock ? attempt(() => getLowStockCount(tenantId)) : null,
    show.disputes ? attempt(() => getOpenDisputeCount(tenantId)) : null,
  ]);
  const num = (r: Awaited<ReturnType<typeof attempt<number>>> | null) => (r && r.ok ? r.value : null);
  return (
    <HomeHero
      name={name}
      storeName={storeName}
      greeting={greetingFor(new Date(), timezone)}
      summary={buildTodaySummary({ pendingOrders: num(p), lowStock: num(l), disputes: num(d) })}
      actions={actions}
    />
  );
}
