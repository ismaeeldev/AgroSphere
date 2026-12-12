"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sparkline } from "@/components/dashboard/charts/Sparkline";
import { useReducedMotion } from "@/components/dashboard/charts/use-chart";
import { computeDelta, formatValue, type FormatOptions } from "@/lib/dashboard/chart-math";
import { cn } from "@/lib/utils";

export interface KpiDelta {
  current: number | null | undefined;
  /** Comparison-period value. A null/0/negative base shows "n/a", never Infinity. */
  previous: number | null | undefined;
  /** "vs previous 30 days" */
  periodLabel: string;
  /** Lower is better (refunds, disputes): colours the chip by good/bad, not by direction. */
  invert?: boolean;
}

export interface KpiCardProps {
  label: string;
  /** Raw number (money = integer minor units). null/undefined shows the empty state. */
  value: number | null | undefined;
  format: FormatOptions;
  /** An element (e.g. <Banknote />), not a component: Server Components cannot pass functions to this client component. Sized by the card. */
  icon?: ReactNode;
  delta?: KpiDelta;
  sparkline?: { values: number[]; label: string };
  /** "How this is calculated" + the date range covered. */
  definition?: { text: string; range: string };
  /** Secondary line under the value (e.g. "12 paid orders"). */
  footnote?: ReactNode;
  href?: string;
  linkLabel?: string;
  loading?: boolean;
  /** Shown instead of the number when there is no data yet. */
  emptyText?: string;
  /** Animate 0 -> value on mount (<= 600 ms; off under reduced motion). */
  countUp?: boolean;
  tone?: "default" | "destructive";
  className?: string;
}

const CARD_H = "min-h-[7.5rem] sm:min-h-[8.5rem]";

export function KpiSkeleton({ label, className }: { label?: string; className?: string }) {
  return (
    <Card role="status" aria-label={label ? `Loading ${label}` : "Loading"} className={cn("gap-2 rounded-xl p-4 shadow-2xs border border-border/80 bg-card/90", CARD_H, className)}>
      <div className="flex items-center justify-between">
        <div className="h-3.5 w-24 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="size-6 animate-pulse rounded-md bg-muted/70 motion-reduce:animate-none" />
      </div>
      <div className="h-7 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="mt-auto h-3 w-32 animate-pulse rounded bg-muted/60 motion-reduce:animate-none" />
    </Card>
  );
}

/** Eases 0 -> target in <= 600 ms. The final text is laid out invisibly underneath so the box never resizes. */
function CountUp({ target, format, animate }: { target: number; format: FormatOptions; animate: boolean }) {
  const final = formatValue(target, format);
  const reduced = useReducedMotion();
  const [anim, setAnim] = useState<number | null>(animate ? 0 : null);
  useEffect(() => {
    if (!animate || reduced || !Number.isFinite(target)) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 600);
      setAnim(p >= 1 ? null : Math.round(target * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, animate, reduced]);
  const shown = reduced || anim === null ? target : anim;
  return (
    <span className="grid">
      <span className="invisible col-start-1 row-start-1" aria-hidden="true">{final}</span>
      <span className="col-start-1 row-start-1" aria-hidden="true">{formatValue(shown, format)}</span>
      <span className="sr-only">{final}</span>
    </span>
  );
}

export function KpiDeltaChip({ delta }: { delta: KpiDelta }) {
  const d = computeDelta(delta.current, delta.previous);
  const Icon = d.kind === "up" ? ArrowUpRight : d.kind === "down" ? ArrowDownRight : Minus;
  const good = d.kind === "flat" || d.kind === "na" ? null : (d.kind === "up") !== !!delta.invert;
  const word = d.kind === "up" ? "Up" : d.kind === "down" ? "Down" : d.kind === "flat" ? "No change" : "No comparison available";
  const capped = d.percent !== null && Math.abs(d.percent) > 999;
  const spoken = capped ? `more than 999%` : d.text.replace(/^[+-]/, "");
  return (
    <span className="inline-flex min-w-0 items-center gap-x-1.5 text-xs text-muted-foreground">
      <span
        title={capped && d.percent !== null ? `Exact change: ${d.percent.toLocaleString("en-US")}%` : undefined}
        className={cn(
          "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium tabular-nums",
          good === true && "bg-success/10 text-success-ink dark:bg-success/20",
          good === false && "bg-destructive/10 text-destructive dark:bg-destructive/20",
          good === null && "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-3" aria-hidden="true" />
        <span aria-hidden="true">{d.text}</span>
        <span className="sr-only">{d.kind === "na" ? word : d.kind === "flat" ? word : `${word} ${spoken}`}</span>
      </span>
      <span className="truncate">{delta.periodLabel}</span>
    </span>
  );
}

export function KpiCard({ label, value, format, icon, delta, sparkline, definition, footnote, href, linkLabel, loading, emptyText, countUp = true, tone = "default", className }: KpiCardProps) {
  if (loading) return <KpiSkeleton label={label} className={className} />;
  const empty = value === null || value === undefined || !Number.isFinite(value);
  return (
    <Card
      role="group"
      aria-label={label}
      className={cn(
        "group/kpi relative flex flex-col justify-between gap-2 rounded-xl border border-border/80 bg-card/90 p-4 shadow-2xs sm:p-5 backdrop-blur-xs transition-[border-color,box-shadow,transform] duration-200 hover:border-border hover:shadow-xs motion-reduce:transition-none",
        CARD_H,
        tone === "destructive" && "border-destructive/30 bg-destructive/5 ring-1 ring-destructive/20",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1 text-xs font-medium text-muted-foreground">
          <span className="truncate tracking-wide">{label}</span>
          {definition ? (
            <Popover>
              <PopoverTrigger
                aria-label={`How ${label} is calculated`}
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground/80 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Info className="size-3" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent className="w-72 text-xs" align="start">
                <p className="font-semibold text-foreground">How this is calculated</p>
                <p className="mt-1 text-muted-foreground">{definition.text}</p>
                <p className="mt-2 text-foreground"><span className="font-medium">Period: </span>{definition.range}</p>
              </PopoverContent>
            </Popover>
          ) : null}
        </p>
        {icon ? (
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/60 text-muted-foreground ring-1 ring-inset ring-border/50 transition-colors group-hover/kpi:text-primary-ink [&>svg]:size-3.5" aria-hidden="true">
            {icon}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-0.5">
        {empty ? (
          <p className="font-heading text-base font-medium text-muted-foreground">{emptyText ?? "No data yet"}</p>
        ) : (
          <p className="font-heading text-[1.75rem] font-semibold tracking-tight text-foreground tabular-nums [overflow-wrap:anywhere] leading-none">
            <CountUp target={value} format={format} animate={countUp} />
          </p>
        )}
      </div>

      <div className="mt-auto flex min-w-0 flex-col gap-2.5 pt-1">
        {!empty && (delta || footnote) ? (
          <div className="flex min-w-0 items-center gap-1.5">
            {delta ? <KpiDeltaChip delta={delta} /> : null}
            {footnote && !delta ? <span className="truncate text-xs tabular-nums leading-none text-muted-foreground">{footnote}</span> : null}
          </div>
        ) : null}
        {href ? (
          <div className="flex items-center border-t border-border/50 pt-2.5">
            <Link
              href={href}
              className="group/link inline-flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground whitespace-nowrap outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              {linkLabel ?? `View`}
              <ArrowUpRight className="size-3 transition-transform duration-150 group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5 motion-reduce:transition-none" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
