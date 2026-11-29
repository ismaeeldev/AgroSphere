import { OperationalCardSkeleton, PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";

export default function TenantDetailLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-8">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <OperationalCardSkeleton lines={6} />
          <OperationalCardSkeleton lines={4} />
        </div>
        <div className="space-y-6">
          <OperationalCardSkeleton lines={2} />
          <OperationalCardSkeleton lines={4} />
          <OperationalCardSkeleton lines={4} />
        </div>
      </div>
    </div>
  );
}
