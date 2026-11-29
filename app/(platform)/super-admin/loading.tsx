import { ChartSkeleton, PageHeaderSkeleton, ShimmeringSkeleton, StatGridSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SuperAdminLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} />
      <StatGridSkeleton count={4} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="min-h-52 rounded-xl border border-border/80 bg-card p-5 space-y-3 shadow-2xs">
            <ShimmeringSkeleton className="h-4 w-28" />
            <ShimmeringSkeleton className="h-8 w-36" />
            <ShimmeringSkeleton className="h-3.5 w-full" />
            <ShimmeringSkeleton className="h-3.5 w-3/4" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ShimmeringSkeleton className="h-6 w-40" />
          <div className="flex gap-2">
            <ShimmeringSkeleton className="h-11 w-36 rounded-md" />
            <ShimmeringSkeleton className="h-11 w-36 rounded-md" />
            <ShimmeringSkeleton className="h-11 w-28 rounded-md" />
          </div>
        </div>
        <ShimmeringSkeleton className="h-64 w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartSkeleton height="h-64" />
        <ChartSkeleton height="h-72" />
      </div>
      <TableSkeleton rows={5} cols={5} toolbar={false} />
    </div>
  );
}
