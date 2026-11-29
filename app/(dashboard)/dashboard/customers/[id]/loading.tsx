import { PageHeaderSkeleton, DetailSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CustomerDetailLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs />
      <DetailSkeleton />
    </div>
  );
}
