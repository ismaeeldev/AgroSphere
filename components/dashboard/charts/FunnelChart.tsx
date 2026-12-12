import { formatValue, ratioPercent } from "@/lib/dashboard/chart-math";
import { cn } from "@/lib/utils";

export interface FunnelStep {
  label: string;
  value: number;
}

/**
 * Funnel as labelled bars (server-renderable, no JS). Each bar is scaled to the FIRST step; the caption
 * gives both "of first step" and "from previous step" so a stage that is larger than the one before it
 * (possible when stages are independent counts) is shown honestly rather than hidden or clamped.
 */
export function FunnelChart({ steps, ariaLabel, className }: { steps: FunnelStep[]; ariaLabel: string; className?: string }) {
  const first = steps[0]?.value ?? 0;
  return (
    <ol aria-label={ariaLabel} className={cn("flex flex-col gap-3", className)}>
      {steps.map((s, i) => {
        const ofFirst = ratioPercent(s.value, first);
        const fromPrev = i === 0 ? null : ratioPercent(s.value, steps[i - 1].value);
        // width attribute on the rect (percentage), not a style attribute: the app CSP blocks style attrs.
        const w = ofFirst === null ? 0 : Math.min(100, ofFirst);
        return (
          <li key={s.label} className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/15 p-3.5 transition-all duration-150 hover:border-border/90 hover:bg-muted/25 motion-reduce:transition-none">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm tabular-nums">
              <span className="flex items-center gap-2.5 font-semibold text-foreground">
                <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background font-mono text-xs font-semibold text-foreground shadow-2xs">
                  {i + 1}
                </span>
                {s.label}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-foreground">{formatValue(s.value, { kind: "number" })}</span>
                <span aria-hidden="true" className="rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                  {ofFirst === null ? "n/a" : `${ofFirst}%`} of first{fromPrev === null ? "" : ` · ${fromPrev}% of prev`}
                </span>
                <span className="sr-only">{ofFirst === null ? "n/a" : `${ofFirst}%`} of first{fromPrev === null ? "" : `, ${fromPrev}% of previous step`}</span>
              </span>
            </div>
            <svg className="h-2.5 w-full" aria-hidden="true" focusable="false">
              <rect width="100%" height="100%" rx="5" className="fill-muted" />
              {w > 0 && <rect width={`${w}%`} height="100%" rx="5" className="fill-[var(--dv-1)]" />}
            </svg>
          </li>
        );
      })}
    </ol>
  );
}
