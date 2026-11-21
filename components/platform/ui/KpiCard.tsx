"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { StatCard, type StatCardProps } from "@/components/shared/StatCard";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Counts a number up once on mount. Reduced-motion users (and SSR) get the final value immediately; the value always
 *  renders in a tabular-nums span so digits do not jitter. */
export function CountUp({ value, format = (n) => n.toLocaleString("en-US"), durationMs = 320 }: { value: number; format?: (n: number) => string; durationMs?: number }) {
  const [shown, setShown] = React.useState(value);
  React.useEffect(() => {
    // Reduced motion / non-finite: duration 0 so the first frame lands on the final value (setState stays async).
    const d = !Number.isFinite(value) || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : durationMs;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = d === 0 ? 1 : Math.min(1, (t - t0) / d);
      setShown(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);
  return <span className="tabular-nums">{format(Math.round(shown))}</span>;
}

/** Super Admin KPI card: StatCard plus a metric definition (keyboard-reachable tooltip) and optional count-up. */
export function KpiCard({ definition, numeric, format, ...rest }: Omit<StatCardProps, "value"> & { definition?: string; numeric?: number; format?: (n: number) => string; value?: React.ReactNode }) {
  const value = numeric !== undefined ? <CountUp value={numeric} format={format} /> : rest.value;
  return (
    <div className="relative">
      <StatCard {...rest} value={value} />
      {definition && (
        <Tooltip>
          <TooltipTrigger render={<button type="button" aria-label={`Definition of ${rest.title}`} className="absolute end-2 bottom-2 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" />}>
            <Info className="size-3.5" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{definition}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
