import { PageHeaderSkeleton, StatGridSkeleton, ChartSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the landing dashboard: header, two tile rows, two charts, leaderboard.
export default function PlatformAnalyticsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading platform analytics</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} />
      <StatGridSkeleton count={4} />
      <StatGridSkeleton count={4} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartSkeleton />
        <ChartSkeleton />
      </div>
      <TableSkeleton rows={5} cols={5} />
    </div>
  );
}
