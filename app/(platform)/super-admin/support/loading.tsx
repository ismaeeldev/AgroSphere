import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the inbox: header, filter row (selects are min-h-11), then the 8-column ticket table.
export default function SupportQueueLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <ShimmeringSkeleton className="h-11 w-36" />
          <ShimmeringSkeleton className="h-11 w-36" />
          <ShimmeringSkeleton className="h-11 w-36" />
          <ShimmeringSkeleton className="h-11 w-36" />
        </div>
        <TableSkeleton rows={8} cols={8} />
      </div>
    </div>
  );
}
