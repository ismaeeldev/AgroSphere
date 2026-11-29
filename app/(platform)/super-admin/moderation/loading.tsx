import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ModerationLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <div className="flex flex-wrap gap-2 border-b pb-2">
        <ShimmeringSkeleton className="h-11 w-32 rounded-lg" />
        <ShimmeringSkeleton className="h-11 w-32 rounded-lg" />
      </div>
      <TableSkeleton rows={6} cols={7} toolbar={false} />
    </div>
  );
}
