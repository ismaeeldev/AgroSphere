"use client";

import { useId, useState, type ReactNode } from "react";
import { AlertCircle, BarChart3, Table2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatValue } from "@/lib/dashboard/chart-math";
import { DASHES, DEFAULT_HEIGHT, seriesColor, type ChartBase } from "./types";

/**
 * Shared chrome for every chart: legend toggles, table-view toggle (the accessible fallback),
 * and the loading / error / empty states. The plot area owns a fixed height class so a state swap
 * never shifts the page (CLS 0).
 */
export function ChartFrame({
  base,
  hidden,
  onToggle,
  children,
  dashed = false,
}: {
  base: ChartBase;
  hidden?: Set<string>;
  onToggle?: (key: string) => void;
  children: ReactNode;
  /** Legend swatches repeat the dash pattern used by line series (secondary, non-colour encoding). */
  dashed?: boolean;
}) {
  const [asTable, setAsTable] = useState(false);
  const tableId = useId();
  const h = base.heightClass ?? DEFAULT_HEIGHT;
  const { series, data } = base;

  if (base.loading) {
    return <div role="status" aria-label="Loading chart" className={cn(h, "w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none", base.className)} />;
  }
  if (base.error) {
    return (
      <div role="alert" className={cn(h, "flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 text-center", base.className)}>
        <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
        <p className="text-sm text-foreground">{base.error}</p>
        {base.onRetry ? (
          <button type="button" onClick={base.onRetry} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9">
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <div className={cn(h, "flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 text-center", base.className)}>
        <BarChart3 className="size-5 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{base.emptyText ?? "No data for this period yet."}</p>
      </div>
    );
  }

  const visible = series.filter((s) => !hidden?.has(s.key));
  return (
    <div className={cn("flex w-full min-w-0 flex-col gap-2", base.className)}>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:min-h-9">
        {series.length > 1 ? (
          <ul className="flex flex-wrap items-center gap-x-1 gap-y-1" aria-label="Series (select to show or hide)">
            {series.map((s, i) => {
              const off = hidden?.has(s.key);
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    aria-pressed={!off}
                    onClick={() => onToggle?.(s.key)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[pressed=false]:text-muted-foreground aria-[pressed=false]:line-through sm:min-h-8"
                  >
                    <svg width="16" height="8" aria-hidden="true" focusable="false" className={off ? "opacity-40" : undefined}>
                      <line x1="0" y1="4" x2="16" y2="4" stroke={seriesColor(s, i)} strokeWidth="3" strokeDasharray={dashed ? DASHES[i % DASHES.length] : undefined} strokeLinecap="round" />
                    </svg>
                    {s.label}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <span />
        )}
        <button
          type="button"
          aria-pressed={asTable}
          aria-controls={tableId}
          onClick={() => setAsTable((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
        >
          <Table2 className="size-3.5" aria-hidden="true" />
          {asTable ? "View as chart" : "View as table"}
        </button>
      </div>
      <div id={tableId}>
        {asTable ? (
          <div className={cn(h, "overflow-auto rounded-md border")} role="region" aria-label={`${base.ariaLabel} (table view)`} tabIndex={0}>
            <table className="w-full min-w-max border-collapse text-sm tabular-nums">
              <caption className="sr-only">{base.ariaLabel}</caption>
              <thead className="sticky top-0 bg-card">
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Period</th>
                  {visible.map((s) => (
                    <th key={s.key} scope="col" className="px-3 py-2 text-right font-medium">{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((d) => {
                  const x = String(d[base.xKey]);
                  return (
                    <tr key={x} className="border-b last:border-0">
                      <th scope="row" className="px-3 py-1.5 text-left font-normal">
                        {(base.xFormatLong ?? base.xFormat ?? String)(x)}
                        {base.partialX === x ? <span className="text-muted-foreground"> (in progress)</span> : null}
                      </th>
                      {visible.map((s) => (
                        <td key={s.key} className="px-3 py-1.5 text-right">{formatValue(typeof d[s.key] === "number" ? (d[s.key] as number) : null, base.format)}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            role="group"
            aria-label={base.ariaLabel}
            className={cn(h, "w-full rounded-md [&_.recharts-surface]:outline-none has-[.recharts-surface:focus-visible]:ring-2 has-[.recharts-surface:focus-visible]:ring-ring has-[.recharts-surface:focus-visible]:ring-offset-2")}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
