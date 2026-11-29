import { ChartSkeleton, OperationalCardSkeleton, StatGridSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors the Home layout (the page streams each widget through its own Suspense + WidgetSkeleton):
// greeting hero, quick-action strip, four key figures, then the grid: revenue trend chart (2 cols) and the
// low-stock list, recent orders table (2 cols) and the setup / AI card.
export default function DashboardHomeLoading() {
  return (
    <SkeletonFrame className="max-w-7xl gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <section aria-hidden="true" data-skeleton="header" className="flex flex-col gap-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-72 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </section>
      <div aria-hidden="true" className="flex gap-2">
        <Skeleton className="h-9 w-32 rounded-lg" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      <StatGridSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2">
          <ChartSkeleton height="h-40" />
        </div>
        <OperationalCardSkeleton lines={5} className="p-5" />
        <div className="sm:col-span-2">
          <TableSkeleton rows={5} cols={4} toolbar={false} />
        </div>
        <OperationalCardSkeleton lines={4} className="p-5" />
      </div>
    </SkeletonFrame>
  );
}
