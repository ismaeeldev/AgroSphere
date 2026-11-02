import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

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
}

export function StatCard({
  title,
  value,
  icon: Icon,
  change,
  description,
  className,
  ...props
}: StatCardProps) {
  return (
    <Card className={cn("overflow-hidden transition-all duration-200 hover:shadow-md", className)} {...props}>
      <CardContent className="p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-muted-foreground truncate">{title}</p>
          {Icon && (
            <div className="rounded-lg bg-muted/60 p-2 text-muted-foreground ring-1 ring-border/50 shrink-0">
              <Icon className="size-4" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="mt-3 flex items-baseline gap-2">
          <span className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground font-mono">
            {value}
          </span>
        </div>

        {(change || description) && (
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            {change && (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 font-medium rounded-md px-1.5 py-0.5",
                  change.trend === "up" && "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
                  change.trend === "down" && "bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-destructive",
                  change.trend === "neutral" && "bg-muted text-muted-foreground"
                )}
              >
                {change.trend === "up" && <ArrowUpRight className="size-3" aria-hidden="true" />}
                {change.trend === "down" && <ArrowDownRight className="size-3" aria-hidden="true" />}
                {change.trend === "neutral" && <Minus className="size-3" aria-hidden="true" />}
                <span>{change.value}</span>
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

