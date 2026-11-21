import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function TenantDetailLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <div className="space-y-6">
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}
