"use client";

import { formatValue } from "@/lib/dashboard/chart-math";
import { DV_BG, dvIndex, type ChartBase } from "./types";

interface Row {
  dataKey?: unknown;
  value?: unknown;
  payload?: Record<string, unknown>;
}

/** One tooltip for every chart: shared across series at the hovered x, exact (unabbreviated) values. */
export function ChartTooltip({ base, active, payload, label, total }: { base: ChartBase; active?: boolean; payload?: readonly Row[]; label?: string | number; total?: boolean }) {
  if (!active || !payload?.length) return null;
  const x = String(label ?? payload[0]?.payload?.[base.xKey] ?? "");
  const rows = payload.filter((p) => base.series.some((s) => s.key === p.dataKey));
  const sum = rows.reduce((a, r) => a + (typeof r.value === "number" ? r.value : 0), 0);
  return (
    <div className="max-w-[min(18rem,80vw)] rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="text-xs text-muted-foreground">
        {(base.xFormatLong ?? base.xFormat ?? String)(x)}
        {base.partialX === x ? " (in progress)" : ""}
      </p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {rows.map((r) => {
          const i = base.series.findIndex((s) => s.key === (r.dataKey as unknown));
          const s = base.series[i];
          return (
            <li key={String(r.dataKey as string)} className="flex items-center justify-between gap-4 tabular-nums">
              <span className="flex min-w-0 items-center gap-1.5">
                <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-[3px] ${DV_BG[dvIndex(s, i)]}`} />
                <span className="truncate text-xs text-muted-foreground">{s.label}</span>
              </span>
              <span className="font-semibold">{formatValue(typeof r.value === "number" ? r.value : null, base.format)}</span>
            </li>
          );
        })}
        {total && rows.length > 1 ? (
          <li className="mt-0.5 flex items-center justify-between gap-4 border-t pt-0.5 tabular-nums">
            <span className="text-xs text-muted-foreground">Total</span>
            <span className="font-semibold">{formatValue(sum, base.format)}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
