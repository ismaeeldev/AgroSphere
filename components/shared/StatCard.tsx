import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Sparkline } from "@/components/dashboard/charts/Sparkline";

/**
 * Standard Metric / Stat Card Component
 * Step 1 Foundation Primitive (Strictly additive, tenant-theme safe)
 *
 * Honors Quality Checklist items:
 * A: One elevation and radius scale, numeric/tabular font presentation
 * B: Non-color-only trend semantics (arrow + text)
 * K: Tabular numerals and right/aligned or prominent metric values
 */

export interface StatCardProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  change?: {
    value: string | number;
    trend?: "up" | "down" | "neutral";
    label?: string;
  };
  description?: string;
  /** Optional real data points (oldest first) drawn as a mini trend line. Never pass invented values. */
  sparkline?: number[];
}

// Never show NaN / Infinity / undefined / null to a user: an unavailable metric reads as an em dash.
function displayValue(v: React.ReactNode): React.ReactNode {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number" && !Number.isFinite(v)) return "—";
  return v;
}

export function StatCard({
  title,
  value,
  icon: Icon,
  change,
  description,
  sparkline,
  className,
  ...props
}: StatCardProps) {
  return (
    <Card className={cn("overflow-hidden rounded-xl border bg-card shadow-xs ring-0 transition-shadow duration-200 hover:shadow-sm motion-reduce:transition-none", className)} {...props}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <p title={title} className="text-[13px] font-medium tracking-wide text-muted-foreground truncate">{title}</p>
          {Icon && (
            <div className="shrink-0 rounded-lg bg-primary-ink/10 p-2 text-primary-ink ring-1 ring-inset ring-primary-ink/15">
              <Icon className="size-4" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="mt-3 flex items-end justify-between gap-3">
          <span className="min-w-0 font-heading text-3xl font-semibold tracking-[-0.02em] text-foreground tabular-nums [overflow-wrap:anywhere]">
            {displayValue(value)}
          </span>
          {sparkline && sparkline.length > 1 ? <div className="w-24 shrink-0"><Sparkline values={sparkline} label={`Trend over the last ${sparkline.length} points`} /></div> : null}
        </div>

        {(change || description) && (
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            {change && (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 font-medium rounded-md px-1.5 py-0.5",
                  change.trend === "up" && "bg-success/10 text-success-ink dark:bg-success/20",
                  change.trend === "down" && "bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-destructive",
                  change.trend === "neutral" && "bg-muted text-muted-foreground"
                )}
              >
                {change.trend === "up" && <ArrowUpRight className="size-3" aria-hidden="true" />}
                {change.trend === "down" && <ArrowDownRight className="size-3" aria-hidden="true" />}
                {change.trend === "neutral" && <Minus className="size-3" aria-hidden="true" />}
                <span>{displayValue(change.value)}</span>
              </span>
            )}
            {change?.label && <span>{change.label}</span>}
            {!change && description && <span>{description}</span>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

