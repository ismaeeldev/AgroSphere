import { PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function ReturnsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex w-full max-w-5xl flex-col gap-4 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-16" />
        <Skeleton className="h-9 w-20" />
        <Skeleton className="h-9 w-24" />
      </div>
      <Skeleton className="h-36 w-full" />
      <Skeleton className="h-36 w-full" />
    </div>
  );
}
