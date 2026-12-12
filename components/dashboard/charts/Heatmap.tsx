import { cn } from "@/lib/utils";

// Quantised single-hue ramp (classes, not inline styles). Text stays in ink tokens; the value is
// ALWAYS printed in the cell so colour never carries the number alone.
const STEPS = ["", "bg-[var(--dv-1)]/[0.08]", "bg-[var(--dv-1)]/[0.16]", "bg-[var(--dv-1)]/[0.28]", "bg-[var(--dv-1)]/[0.42]"] as const;

export function stepFor(v: number | null, max: number): number {
  if (v === null || !Number.isFinite(v) || v <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((v / max) * 4)));
}

export interface HeatmapProps {
  rowLabel: string;
  rowHeaders: { key: string; label: string; meta?: string }[];
  colHeaders: string[];
  /** cells[row][col]; null = not reached / no data (rendered as an en dash, announced). */
  cells: (number | null)[][];
  format: (v: number) => string;
  caption: string;
  metaLabel?: string;
}

/** Cohort/retention style matrix as a real table (sticky row header, scrolls sideways on small screens). */
export function Heatmap({ rowLabel, rowHeaders, colHeaders, cells, format, caption, metaLabel }: HeatmapProps) {
  let max = 0;
  for (const r of cells) for (const v of r) if (v !== null && v > max) max = v;
  return (
    <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs" role="region" aria-label={`${caption} (scrolls sideways on small screens)`} tabIndex={0}>
      <table className="w-full min-w-[40rem] border-collapse text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border/80 bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <th scope="col" className="sticky left-0 z-10 bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))] px-4 py-2.5 text-left font-semibold">{rowLabel}</th>
            {metaLabel ? <th scope="col" className="px-3 py-2.5 text-right font-semibold">{metaLabel}</th> : null}
            {colHeaders.map((c) => (
              <th key={c} scope="col" className="px-2.5 py-2.5 text-right font-semibold">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rowHeaders.map((r, ri) => (
            <tr key={r.key} className="group transition-colors duration-150 hover:bg-muted/20 motion-reduce:transition-none">
              <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-2.5 text-left font-mono text-xs font-semibold text-foreground transition-colors duration-150 group-hover:bg-muted/20 motion-reduce:transition-none">{r.label}</th>
              {metaLabel ? <td className="px-3 py-2.5 text-right font-mono text-xs font-medium text-muted-foreground">{r.meta}</td> : null}
              {cells[ri].map((v, ci) => (
                <td key={ci} className={cn("px-2.5 py-2.5 text-right font-mono text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none", STEPS[stepFor(v, max)])}>
                  {v === null ? <span className="text-muted-foreground/60" aria-label="not reached yet">&ndash;</span> : format(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
