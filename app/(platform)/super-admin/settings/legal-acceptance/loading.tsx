import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function LegalAcceptanceLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <ShimmeringSkeleton className="h-11 w-full rounded-lg" />
      <ShimmeringSkeleton className="h-16 w-full rounded-xl" />
      <TableSkeleton rows={5} cols={6} toolbar={false} />
    </div>
  );
}
