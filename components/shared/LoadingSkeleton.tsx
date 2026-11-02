import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

// ThemeGuideline.md Section 7.5: "The 'shine' keyframe already defined in
// app/globals.css is retained for premium loading shimmer effects on skeleton
// elements" — this is the one place that promise is actually delivered, so every
// skeleton shape gets the shimmer sweep automatically rather than each future
// module hand-rolling its own. Paused automatically under prefers-reduced-motion
// via the global CSS guard, same as every other animation in the project.
function ShimmerSweep() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0 -translate-x-full animate-[shine_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/10" />
    </div>
  );
}

/** The bare shimmer shape, for skeletons whose layout none of the presets below match. */
export function ShimmeringSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton className={cn("relative overflow-hidden", className)}>
      <ShimmerSweep />
    </Skeleton>
  );
}

export function CardSkeleton() {
  return (
    <div className="rounded-2xl border bg-card overflow-hidden">
      <ShimmeringSkeleton className="h-48 w-full rounded-none" />
      <div className="p-4 space-y-3">
        <ShimmeringSkeleton className="h-4 w-3/4" />
        <ShimmeringSkeleton className="h-4 w-1/2" />
        <ShimmeringSkeleton className="h-6 w-1/3" />
      </div>
    </div>
  );
}

export function TableRowSkeleton({ columns }: { columns: number }) {
  return (
    <tr className="h-12 border-b">
      {Array.from({ length: columns }).map((_, i) => (
        <td key={i} className="px-4">
          <ShimmeringSkeleton className="h-4 w-full" />
        </td>
      ))}
    </tr>
  );
}

export function TextLineSkeleton({ width = "w-full" }: { width?: string }) {
  return <ShimmeringSkeleton className={cn("h-4", width)} />;
}

/** Standard page header skeleton for zero-CLS route loading states */
export function PageHeaderSkeleton({ hasBreadcrumbs = false, hasActions = true }: { hasBreadcrumbs?: boolean; hasActions?: boolean }) {
  return (
    <div className="flex flex-col gap-4 pb-6 pt-2 md:gap-6">
      {hasBreadcrumbs && (
        <div className="flex items-center gap-2">
          <ShimmeringSkeleton className="h-3 w-16" />
          <ShimmeringSkeleton className="h-3 w-3" />
          <ShimmeringSkeleton className="h-3 w-24" />
        </div>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <ShimmeringSkeleton className="h-8 w-48 sm:w-64" />
          <ShimmeringSkeleton className="h-4 w-60 sm:w-80" />
        </div>
        {hasActions && (
          <div className="flex items-center gap-2 shrink-0">
            <ShimmeringSkeleton className="h-10 w-28 rounded-lg" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Stat/KPI Grid skeleton */
export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl border bg-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <ShimmeringSkeleton className="h-4 w-24" />
            <ShimmeringSkeleton className="size-8 rounded-lg" />
          </div>
          <ShimmeringSkeleton className="h-8 w-32" />
          <ShimmeringSkeleton className="h-3 w-28" />
        </div>
      ))}
    </div>
  );
}

/** Standard table view skeleton matching full data table layouts */
export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="p-4 border-b flex items-center justify-between gap-4">
        <ShimmeringSkeleton className="h-9 w-64 rounded-lg" />
        <ShimmeringSkeleton className="h-9 w-32 rounded-lg" />
      </div>
      <div className="divide-y">
        <div className="h-10 bg-muted/30 flex items-center px-4 gap-4">
          {Array.from({ length: cols }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-4 flex-1" />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="h-14 flex items-center px-4 gap-4">
            {Array.from({ length: cols }).map((_, c) => (
              <ShimmeringSkeleton key={c} className="h-4 flex-1" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
