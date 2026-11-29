"use client";

import { useMemo } from "react";
import type { RevenuePoint } from "@/lib/finance/queries";
import type { FinanceRange } from "@/lib/finance/ranges";
import { formatBucket, formatValue } from "@/lib/dashboard/chart-math";
import { revenueChartData } from "@/lib/dashboard/chart-export";
import { CartesianChart } from "@/components/dashboard/charts/CartesianChart";

// Revenue-over-time on the shared chart kit: single series (no legend box), zero baseline, crosshair +
// exact-value tooltip, table view and an aria-label summary. Series arrive as major-unit numbers from
// the finance query and are converted ONCE to integer minor units here, so every figure the chart
// shows (axis, tooltip, table) comes from the same cents and sums match the KPI tiles exactly.
export function RevenueChart({ series, range, currency, heightClass = "h-64 sm:h-72" }: { series: RevenuePoint[]; range: FinanceRange; currency: string; heightClass?: string }) {
  const unit = range === "ytd" ? "month" : "day";
  const data = useMemo(() => revenueChartData(series, currency), [series, currency]);
  const totalMinor = data.reduce((a, d) => a + d.revenue, 0);
  const last = series.length ? series[series.length - 1].bucket : undefined;
  return (
    <CartesianChart
      variant="area"
      data={data}
      xKey="bucket"
      series={[{ key: "revenue", label: "Revenue" }]}
      format={{ kind: "money", currency }}
      xFormat={(b) => formatBucket(b, unit)}
      xFormatLong={(b) => formatBucket(b, unit, true)}
      partialX={last}
      heightClass={heightClass}
      ariaLabel={`Revenue per ${unit} over the selected period, ${series.length} data points, total ${formatValue(totalMinor, { kind: "money", currency })}. The most recent ${unit} is still in progress. Focus the chart and use the arrow keys to read each point, or switch to the table view.`}
      emptyText="No revenue in this period."
    />
  );
}
