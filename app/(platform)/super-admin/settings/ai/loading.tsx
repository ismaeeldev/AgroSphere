import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AiTrialLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <ShimmeringSkeleton className="h-11 w-full rounded-lg" />
      <TableSkeleton rows={6} cols={4} />
    </div>
  );
}
