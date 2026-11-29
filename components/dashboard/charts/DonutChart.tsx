"use client";

import { useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatValue, ratioPercent } from "@/lib/dashboard/chart-math";
import { cn } from "@/lib/utils";
import { ChartFrame } from "./ChartFrame";
import { DV_BG, dvColor, type ChartBase } from "./types";
import { useReducedMotion } from "./use-chart";

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  /** 1-8, pins the colour to the entity. */
  color?: number;
}

/** Part-to-whole, <= 6 slices (the caller folds the tail into "Other"). Centre shows the total; slices carry their share in the legend list. */
export function DonutChart({ slices, format, ariaLabel, heightClass = "h-64", loading, error, onRetry, emptyText, totalLabel = "Total" }: { slices: DonutSlice[]; format: ChartBase["format"]; ariaLabel: string; heightClass?: string; loading?: boolean; error?: string | null; onRetry?: () => void; emptyText?: string; totalLabel?: string }) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState<string | null>(null);
  const live = slices.filter((s) => s.value > 0);
  const total = live.reduce((a, s) => a + s.value, 0);
  const base: ChartBase = {
    data: live.map((s) => ({ x: s.label, v: s.value })),
    xKey: "x",
    series: [{ key: "v", label: "Value" }],
    format,
    ariaLabel,
    heightClass,
    loading,
    error,
    onRetry,
    emptyText,
  };
  const idx = (s: DonutSlice, i: number) => (s.color ? s.color - 1 : i) % 8;
  return (
    <ChartFrame base={base}>
      <div className="flex h-full w-full flex-col items-center gap-4 sm:flex-row">
        <div className="relative h-40 w-40 shrink-0 sm:h-full sm:w-1/2">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={live} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="var(--card)" strokeWidth={2} isAnimationActive={!reduced} animationDuration={600} onMouseEnter={(_, i) => setActive(live[i]?.key ?? null)} onMouseLeave={() => setActive(null)}>
                {live.map((s, i) => (
                  <Cell key={s.key} fill={dvColor(idx(s, i))} />
                ))}
              </Pie>
              <Tooltip isAnimationActive={false} formatter={(v) => formatValue(Number(v), format)} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} itemStyle={{ color: "var(--popover-foreground)" }} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xs text-muted-foreground">{totalLabel}</span>
            <span className="font-heading text-lg font-semibold tabular-nums">{formatValue(total, format)}</span>
          </div>
        </div>
        <ul className="flex min-w-0 flex-1 flex-col gap-1 self-stretch overflow-auto">
          {live.map((s, i) => (
            <li key={s.key} className={cn("flex items-center justify-between gap-3 rounded-md px-2 py-1 text-sm tabular-nums", active === s.key && "bg-muted")}>
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", DV_BG[idx(s, i)])} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="shrink-0">
                {formatValue(s.value, format)} <span className="text-muted-foreground">({ratioPercent(s.value, total) ?? 0}%)</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </ChartFrame>
  );
}
