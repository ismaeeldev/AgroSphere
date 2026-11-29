"use client";

import { Banknote, PackageOpen, ShoppingCart } from "lucide-react";
import { Section } from "@/components/dashboard/ui/GallerySection";
import { KpiCard, KpiSkeleton } from "@/components/dashboard/ui/KpiCard";
import { AreaChart, BarChart, ComboChart, DonutChart, FunnelChart, Heatmap, HorizontalBarChart, LineChart, Sparkline } from "@/components/dashboard/charts/lazy";
import { formatBucket } from "@/lib/dashboard/chart-math";

// Gallery section for the chart kit and KpiCard. Money values are integer minor units (cents).
const MONEY = { kind: "money", currency: "USD" } as const;
const DAYS = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
const REV = [12400, 18800, 9600, 22100, 30500, 27800, 15200, 19900, 24300, 28100, 33400, 21700, 26800, 12900];
const DAILY = DAYS.map((d, i) => ({ day: d, revenue: REV[i], refunds: Math.round(REV[i] * 0.06), orders: 2 + (i % 5) }));
const MONTHS = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const STACK = MONTHS.map((m, i) => ({ month: m, seeds: 40000 + i * 3000, fert: 25000 + (i % 3) * 5000, tools: 9000 + i * 1200 }));
const TOP = [
  { name: "Hybrid maize seed 10 kg", revenue: 184200 },
  { name: "NPK 15-15-15 fertiliser", revenue: 142600 },
  { name: "Drip irrigation kit", revenue: 98800 },
  { name: "Knapsack sprayer 16 L", revenue: 61500 },
  { name: "Mulch film roll", revenue: 30200 },
];
const dayLabel = (d: string) => formatBucket(d, "day");
const dayLong = (d: string) => formatBucket(d, "day", true);

export function GalleryCharts() {
  return (
    <>
      <Section title="KPI cards">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard label="Revenue" icon={<Banknote />} value={1234567} format={MONEY} delta={{ current: 1234567, previous: 1000000, periodLabel: "vs previous 30 days" }} sparkline={{ values: REV, label: "Revenue per day, 14 days" }} definition={{ text: "Sum of paid orders minus refunds.", range: "Last 30 days, store time zone" }} />
          <KpiCard label="Refunds" icon={<ShoppingCart />} value={4200} format={MONEY} delta={{ current: 4200, previous: 3000, periodLabel: "vs previous 30 days", invert: true }} footnote="3 orders" />
          <KpiCard label="Open disputes" icon={<PackageOpen />} value={2} format={{ kind: "number" }} tone="destructive" countUp={false} delta={{ current: 2, previous: 0, periodLabel: "vs previous 30 days", invert: true }} />
          <KpiCard label="Average order value" value={null} format={MONEY} emptyText="No orders yet" />
          <KpiSkeleton label="Orders" />
        </div>
      </Section>
      <Section title="Line, area and bar charts">
        <div className="grid gap-6 lg:grid-cols-2">
          <LineChart data={DAILY} xKey="day" series={[{ key: "revenue", label: "Revenue" }, { key: "refunds", label: "Refunds" }]} format={MONEY} xFormat={dayLabel} xFormatLong={dayLong} partialX={DAYS[13]} ariaLabel="Revenue and refunds per day, 14 days" />
          <AreaChart data={DAILY} xKey="day" series={[{ key: "revenue", label: "Revenue" }]} format={MONEY} xFormat={dayLabel} xFormatLong={dayLong} partialX={DAYS[13]} ariaLabel="Revenue per day, 14 days" />
          <BarChart stacked data={STACK} xKey="month" series={[{ key: "seeds", label: "Seeds" }, { key: "fert", label: "Fertiliser" }, { key: "tools", label: "Tools" }]} format={MONEY} xFormat={(m) => formatBucket(`${m}-01`, "month")} xFormatLong={(m) => formatBucket(`${m}-01`, "month", true)} ariaLabel="Revenue by category per month, stacked" />
          <ComboChart data={DAILY} xKey="day" series={[{ key: "revenue", label: "Revenue", kind: "bar" }, { key: "refunds", label: "Refunds", kind: "line" }]} format={MONEY} xFormat={dayLabel} xFormatLong={dayLong} ariaLabel="Revenue (bars) and refunds (line) per day on one axis" />
        </div>
      </Section>
      <Section title="Part to whole and ranking">
        <div className="grid gap-6 lg:grid-cols-2">
          <DonutChart slices={TOP.map((t, i) => ({ key: `p${i}`, label: t.name, value: t.revenue }))} format={MONEY} totalLabel="Revenue" ariaLabel="Revenue share by product" />
          <HorizontalBarChart data={TOP} xKey="name" series={[{ key: "revenue", label: "Revenue" }]} format={MONEY} heightClass="h-64" ariaLabel="Top products by revenue" />
        </div>
      </Section>
      <Section title="Funnel, heatmap, sparkline">
        <div className="grid gap-6 lg:grid-cols-2">
          <FunnelChart ariaLabel="Diagnosis funnel" steps={[{ label: "Submitted", value: 120 }, { label: "Recommendation given", value: 84 }, { label: "Resulting order placed", value: 19 }]} />
          <Heatmap caption="Retention by signup month" rowLabel="Cohort" metaLabel="Customers" rowHeaders={[{ key: "a", label: "2026-09", meta: "40" }, { key: "b", label: "2026-10", meta: "52" }]} colHeaders={["M0", "M1", "M2"]} cells={[[100, 42.5, 30], [100, 38, null]]} format={(v) => `${v}%`} />
        </div>
        <Sparkline values={REV} label="Revenue per day, 14 days" className="max-w-xs" />
      </Section>
      <Section title="Chart states">
        <div className="grid gap-6 lg:grid-cols-3">
          <LineChart loading data={[]} xKey="day" series={[{ key: "revenue", label: "Revenue" }]} format={MONEY} ariaLabel="Loading example" heightClass="h-40" />
          <LineChart error="Could not load revenue." onRetry={() => undefined} data={[]} xKey="day" series={[{ key: "revenue", label: "Revenue" }]} format={MONEY} ariaLabel="Error example" heightClass="h-40" />
          <LineChart data={[]} xKey="day" series={[{ key: "revenue", label: "Revenue" }]} format={MONEY} ariaLabel="Empty example" emptyText="No revenue in this period." heightClass="h-40" />
        </div>
      </Section>
    </>
  );
}
