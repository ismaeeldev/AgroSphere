"use client";

import { useMemo } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { extent, formatCompact, niceMoneyTicks, niceTicks } from "@/lib/dashboard/chart-math";
import { ChartFrame } from "./ChartFrame";
import { ChartTooltip } from "./ChartTooltip";
import { DASHES, seriesColor, type ChartBase } from "./types";
import { useReducedMotion, useSeriesToggle } from "./use-chart";

export interface CartesianProps extends ChartBase {
  /** line | area | bar | combo (per-series `kind`), drawn on ONE shared value axis. */
  variant: "line" | "area" | "bar" | "combo";
  stacked?: boolean;
  /** Horizontal bars (categories on the y axis); only meaningful for variant "bar". */
  horizontal?: boolean;
  /** Bars/areas/lines all start at zero unless a line chart explicitly opts out. */
  zeroBaseline?: boolean;
}

const ANIM_MS = 600;
const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function CartesianChart(props: CartesianProps) {
  const { variant, stacked = false, horizontal = false, zeroBaseline = true, data, xKey, series, format, xFormat } = props;
  const reduced = useReducedMotion();
  const { hidden, toggle } = useSeriesToggle(series.map((s) => s.key));
  const shown = series.filter((s) => !hidden.has(s.key));
  const kindOf = (s: (typeof series)[number]) => s.kind ?? (variant === "combo" ? "bar" : variant);
  const shownSig = shown.map((x) => x.key).join("|");
  const hasBar = shown.some((s) => kindOf(s) === "bar");

  const axis = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const d of data) {
      const vals = shown.map((s) => (typeof d[s.key] === "number" ? (d[s.key] as number) : 0));
      const [a, b] = extent(stacked ? [vals.reduce((x, y) => x + y, 0), Math.min(0, ...vals)] : vals);
      lo = Math.min(lo, a);
      hi = Math.max(hi, b);
    }
    if (lo === Infinity) return { ticks: [0, 1], domain: [0, 1] as [number, number] };
    const zero = zeroBaseline || hasBar || variant === "area";
    return format.kind === "money" ? niceMoneyTicks(zero ? Math.min(0, lo) : lo, hi, format.currency ?? "USD") : niceTicks(lo, hi, 5, zero);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, shownSig, stacked, zeroBaseline, hasBar, variant, format.kind, format.currency]);

  const tickLabel = (v: number) => formatCompact(v, format);
  const yWidth = Math.min(88, Math.max(36, Math.max(...axis.ticks.map((t) => tickLabel(t).length)) * 7 + 10));
  const catWidth = horizontal ? Math.min(172, Math.max(64, Math.min(22, Math.max(...data.map((d) => String(d[xKey]).length))) * 7 + 12)) : 0;
  const lineCount = shown.filter((s) => kindOf(s) === "line").length;
  const tickStyle = { fill: "var(--dv-axis)", fontSize: 12 } as const;
  const xTick = xFormat ?? ((x: string) => x);
  const base: ChartBase = props;

  const seriesEls = shown.map((s) => {
    const i = series.indexOf(s);
    const color = seriesColor(s, i);
    const k = kindOf(s);
    const anim = { isAnimationActive: !reduced, animationDuration: ANIM_MS, animationEasing: "ease-out" as const };
    if (k === "bar") {
      // 4px rounded data end, anchored to the baseline; 2px surface gap between neighbours via stroke.
      const radius: [number, number, number, number] = stacked ? [0, 0, 0, 0] : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0];
      return <Bar key={s.key} dataKey={s.key} name={s.label} fill={color} stroke="var(--card)" strokeWidth={stacked ? 1 : 0} radius={radius} stackId={stacked ? "a" : undefined} maxBarSize={horizontal ? 24 : 48} {...anim} />;
    }
    if (k === "area") {
      return <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color} strokeWidth={2} fill={color} fillOpacity={stacked ? 0.55 : 0.14} stackId={stacked ? "a" : undefined} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} {...anim} />;
    }
    return <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color} strokeWidth={2} strokeDasharray={lineCount > 1 ? DASHES[i % DASHES.length] : undefined} dot={data.length <= 2 ? { r: 3 } : false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} {...anim} />;
  });

  return (
    <ChartFrame base={base} hidden={hidden} onToggle={toggle} dashed={lineCount > 1}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: horizontal ? 28 : 12, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid horizontal={!horizontal} vertical={horizontal} stroke="var(--dv-grid)" />
          {horizontal ? (
            <>
              <XAxis type="number" ticks={axis.ticks} domain={axis.domain} tickFormatter={tickLabel} tickLine={false} axisLine={false} tick={tickStyle} minTickGap={16} />
              <YAxis type="category" dataKey={xKey} width={catWidth} tickFormatter={(v: string) => truncate(xTick(String(v)), 22)} tickLine={false} axisLine={false} tick={tickStyle} interval={0} />
            </>
          ) : (
            <>
              <XAxis dataKey={xKey} tickFormatter={(v: string) => xTick(String(v))} interval="preserveStartEnd" minTickGap={24} tickMargin={6} tickLine={false} axisLine={{ stroke: "var(--dv-grid)" }} tick={tickStyle} padding={hasBar ? { left: 8, right: 8 } : undefined} />
              <YAxis width={yWidth} ticks={axis.ticks} domain={axis.domain} tickFormatter={tickLabel} tickLine={false} axisLine={false} tick={tickStyle} />
            </>
          )}
          <Tooltip
            cursor={hasBar ? { fill: "var(--dv-grid)" } : { stroke: "var(--dv-axis)", strokeWidth: 1, strokeDasharray: "3 3" }}
            content={(p) => <ChartTooltip base={base} active={p.active} payload={p.payload} label={p.label} total={stacked} />}
            isAnimationActive={false}
          />
          {seriesEls}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
