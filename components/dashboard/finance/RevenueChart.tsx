"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { RevenuePoint } from "@/lib/finance/queries";
import type { FinanceRange } from "@/lib/finance/ranges";
import { formatMoney } from "@/lib/discounts/shared";

// Module 6.6 — revenue-over-time line chart, built on recharts (Module 1.2's already-installed
// charting library — no second charting dependency). Single series: no legend box (the card title
// names it), a 2px line, recessive horizontal grid, crosshair + tooltip on hover.
function bucketLabel(bucket: string, range: FinanceRange, long = false): string {
  const d = new Date(`${bucket}T00:00:00Z`);
  if (range === "ytd") {
    return new Intl.DateTimeFormat(undefined, { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: long ? "numeric" : undefined, timeZone: "UTC" }).format(d);
}

function compactMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(value);
  }
}

export function RevenueChart({ series, range, currency }: { series: RevenuePoint[]; range: FinanceRange; currency: string }) {
  const tickInterval = range === "7d" || range === "ytd" ? 0 : "preserveStartEnd";
  return (
    // recharts' accessibility layer makes the chart surface focusable (arrow keys step the
    // tooltip through the points) — swap the browser's default outline for the project's ring.
    <div
      className="h-64 w-full rounded-md sm:h-72 [&_.recharts-surface]:outline-none has-[.recharts-surface:focus-visible]:ring-2 has-[.recharts-surface:focus-visible]:ring-ring has-[.recharts-surface:focus-visible]:ring-offset-2"
      // role="group", not "img": an img role would hide the focusable, keyboard-steppable surface
      // inside it from assistive tech.
      role="group"
      aria-label={`Revenue over the selected period, ${series.length} data points — focus the chart and use the arrow keys to read each point`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
          <XAxis
            dataKey="bucket"
            tickFormatter={(b: string) => bucketLabel(b, range)}
            interval={tickInterval}
            minTickGap={24}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <YAxis
            width={56}
            tickFormatter={(v: number) => compactMoney(v, currency)}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
          />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1, strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as RevenuePoint;
              return (
                <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
                  <p className="text-xs text-muted-foreground">{bucketLabel(p.bucket, range, true)}</p>
                  <p className="font-semibold tabular-nums">{formatMoney(p.revenue, currency)}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.orders} paid {p.orders === 1 ? "order" : "orders"}
                  </p>
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="revenue"
            stroke="var(--primary)"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
