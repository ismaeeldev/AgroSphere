import { OperationalCardSkeleton, PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ObservabilityLoading() {
  return (
    <div className="flex min-w-0 max-w-6xl flex-col gap-6" role="status" aria-busy="true" aria-label="Loading observability">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <OperationalCardSkeleton lines={3} />
      <OperationalCardSkeleton lines={4} />
      <OperationalCardSkeleton lines={4} />
      <OperationalCardSkeleton lines={3} />
    </div>
  );
}
