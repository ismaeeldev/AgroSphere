import { CardSkeleton, PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ObservabilityLoading() {
  return (
    <div className="flex min-w-0 max-w-6xl flex-col gap-6" role="status" aria-busy="true" aria-label="Loading observability">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );
}
