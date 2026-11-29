import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function TenantsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
        <ShimmeringSkeleton className="h-11 w-64 rounded-md" />
        <ShimmeringSkeleton className="h-11 w-40 rounded-md" />
        <ShimmeringSkeleton className="h-11 w-40 rounded-md" />
      </div>
      <TableSkeleton rows={7} cols={6} toolbar={false} footer={true} />
    </div>
  );
}
