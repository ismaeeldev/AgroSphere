import { Skeleton } from "@/components/ui/skeleton";
import { ChartSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function GalleryLoading() {
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <span className="sr-only">Loading…</span>
      <Skeleton data-skeleton="header" className="h-7 w-40" />
      <Skeleton className="h-32 w-full" />
      <TableSkeleton rows={5} cols={5} />
      <ChartSkeleton />
    </div>
  );
}
