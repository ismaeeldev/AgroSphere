import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

// Flat static pulse (no shimmer sweep). The pulse is disabled under prefers-reduced-motion.
/** The bare skeleton shape. Name kept for existing importers. */
export function ShimmeringSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("motion-reduce:animate-none", className)} />;
}
export { ShimmeringSkeleton as FlatSkeleton };

/** Card-view list skeleton (below md). Shared by the DataTable cold load and the routes' loading.tsx via TableSkeleton `cards`. */
export function MobileCardSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ul className="divide-y md:hidden" aria-hidden="true" data-mobile-cards-skeleton>
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <ShimmeringSkeleton className="h-5 w-2/3" />
            <ShimmeringSkeleton className="h-5 w-16" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ShimmeringSkeleton className="h-4 w-full" />
            <ShimmeringSkeleton className="h-4 w-full" />
            <ShimmeringSkeleton className="h-4 w-4/5" />
            <ShimmeringSkeleton className="h-4 w-3/5" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Storefront-style image card skeleton (kept for the storefront). */
export function CardSkeleton() {
  return (
    <div className="rounded-lg border bg-card overflow-hidden">
      <ShimmeringSkeleton className="h-48 w-full rounded-none" />
      <div className="p-4 space-y-3">
        <ShimmeringSkeleton className="h-4 w-3/4" />
        <ShimmeringSkeleton className="h-4 w-1/2" />
        <ShimmeringSkeleton className="h-6 w-1/3" />
      </div>
    </div>
  );
}

/** Compact operational card skeleton (title + a few lines, no image). */
export function OperationalCardSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("rounded-lg border bg-card p-4 space-y-3", className)}>
      <ShimmeringSkeleton className="h-4 w-32" />
      {Array.from({ length: lines }).map((_, i) => (
        <ShimmeringSkeleton key={i} className={cn("h-3.5", i === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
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
export function PageHeaderSkeleton({ hasBreadcrumbs = false, hasActions = true, className }: { hasBreadcrumbs?: boolean; hasActions?: boolean; className?: string }) {
  return (
    <div className={cn("relative flex flex-col gap-3 pb-4 pt-1", className)}>
      {hasBreadcrumbs && (
        <div className="flex items-center gap-2">
          <ShimmeringSkeleton className="h-3 w-16" />
          <ShimmeringSkeleton className="h-3 w-3" />
          <ShimmeringSkeleton className="h-3 w-24" />
        </div>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="space-y-2">
          <ShimmeringSkeleton className="h-7 w-48 sm:h-8 sm:w-64" />
          <ShimmeringSkeleton className="h-4 w-60 sm:w-80" />
        </div>
        {hasActions && (
          <div className="flex items-center gap-2 shrink-0">
            <ShimmeringSkeleton className="h-9 w-28 rounded-md" />
          </div>
        )}
      </div>
      <div aria-hidden="true" className="mt-1 h-px w-full bg-border" />
    </div>
  );
}

/** Stat/KPI grid skeleton (flat, compact). */
export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-lg border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <ShimmeringSkeleton className="h-4 w-24" />
            <ShimmeringSkeleton className="size-8 rounded-md" />
          </div>
          <ShimmeringSkeleton className="h-7 w-28" />
          <ShimmeringSkeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

/**
 * Standard table view skeleton matching full data table layouts. Optional `chips` (a filter-chip row above the
 * toolbar), `toolbar` (search + column/density control, on by default) and `footer` (pagination bar) let each
 * page mirror its own DataTable chrome so nothing shifts when the real table arrives.
 */
export function TableSkeleton({ rows = 5, cols = 5, chips = 0, toolbar = true, footer = false, cards = false }: { rows?: number; cols?: number; chips?: number; toolbar?: boolean; footer?: boolean; cards?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {chips > 0 && (
        <div className="flex flex-wrap gap-2" aria-hidden="true">
          {Array.from({ length: chips }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
      )}
      <div className="rounded-xl border bg-card shadow-xs overflow-hidden">
        {toolbar && (
          <div className="p-3 border-b flex items-center justify-between gap-4">
            <ShimmeringSkeleton className={cards ? "h-9 w-full max-w-64 rounded-md" : "h-9 w-64 rounded-md"} />
            <ShimmeringSkeleton className={cards ? "h-9 w-20 shrink-0 rounded-md md:w-32" : "h-9 w-32 rounded-md"} />
          </div>
        )}
        {cards && <MobileCardSkeleton count={Math.min(rows, 5)} />}
        <div className={cn("divide-y", cards && "max-md:hidden")}>
          <div className="h-11 bg-muted/50 flex items-center px-4 gap-4">
            {Array.from({ length: cols }).map((_, i) => (
              <ShimmeringSkeleton key={i} className="h-3 flex-1" />
            ))}
          </div>
          {Array.from({ length: rows }).map((_, r) => (
            <div key={r} className="h-12 flex items-center px-4 gap-4">
              {Array.from({ length: cols }).map((_, c) => (
                <ShimmeringSkeleton key={c} className="h-4 flex-1" />
              ))}
            </div>
          ))}
        </div>
        {footer && (
          <div className="flex items-center justify-between gap-4 border-t px-4 py-3">
            <ShimmeringSkeleton className="h-4 w-32" />
            <div className="flex items-center gap-2">
              <ShimmeringSkeleton className="h-9 w-20 rounded-md" />
              <ShimmeringSkeleton className="h-9 w-20 rounded-md" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Form page skeleton: labelled fields in a bordered panel. */
export function FormSkeleton({ fields = 5, className }: { fields?: number; className?: string }) {
  return (
    <div className={cn("rounded-lg border bg-card p-4 space-y-4", className)}>
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2">
          <ShimmeringSkeleton className="h-3.5 w-28" />
          <ShimmeringSkeleton className="h-9 w-full rounded-md" />
        </div>
      ))}
      <div className="flex justify-end gap-2 pt-2">
        <ShimmeringSkeleton className="h-9 w-20 rounded-md" />
        <ShimmeringSkeleton className="h-9 w-24 rounded-md" />
      </div>
    </div>
  );
}

/** Two-column detail page skeleton (main content + side panel). */
export function DetailSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <OperationalCardSkeleton lines={5} />
        <OperationalCardSkeleton lines={4} />
      </div>
      <div className="space-y-4">
        <OperationalCardSkeleton lines={3} />
        <OperationalCardSkeleton lines={2} />
      </div>
    </div>
  );
}

/** Simple list (rows with leading icon + two text lines). */
export function ListSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("divide-y rounded-lg border bg-card", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <ShimmeringSkeleton className="size-8 rounded-md" />
          <div className="flex-1 space-y-1.5">
            <ShimmeringSkeleton className="h-3.5 w-1/3" />
            <ShimmeringSkeleton className="h-3 w-1/2" />
          </div>
          <ShimmeringSkeleton className="h-5 w-14 rounded-md" />
        </div>
      ))}
    </div>
  );
}

/** Chart panel skeleton. */
export function ChartSkeleton({ height = "h-64", className }: { height?: string; className?: string }) {
  return (
    <div className={cn("rounded-lg border bg-card p-4 space-y-4", className)}>
      <div className="flex items-center justify-between">
        <ShimmeringSkeleton className="h-4 w-36" />
        <ShimmeringSkeleton className="h-8 w-24 rounded-md" />
      </div>
      <ShimmeringSkeleton className={cn("w-full", height)} />
    </div>
  );
}
