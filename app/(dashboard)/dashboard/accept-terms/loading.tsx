import { PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function AcceptTermsLoading() {
  return (
    <div role="status" aria-busy="true" className="mx-auto flex max-w-xl flex-col gap-4 py-8">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} />
      <Skeleton className="h-11 w-2/3" />
      <Skeleton className="h-11 w-1/2" />
    </div>
  );
}
