import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonChipRow, SkeletonFrame, SkeletonPaginationBar, SkeletonSearchRow } from "@/components/dashboard/skeletons";

// Mirrors SupportInboxClient: header, search + chips, a stack of separate message cards (sender line, subject,
// two body lines), then the pagination bar.
export default function SupportInboxLoading() {
  return (
    <SkeletonFrame className="max-w-7xl gap-6">
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} className="pb-0" />
      <SkeletonSearchRow />
      <SkeletonChipRow count={3} />
      <div aria-hidden="true" className="flex flex-col gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <ShimmeringSkeleton className="h-4 w-44" />
              <ShimmeringSkeleton className="h-3 w-24" />
            </div>
            <ShimmeringSkeleton className="h-4 w-72 max-w-full" />
            <ShimmeringSkeleton className="h-3.5 w-full" />
            <ShimmeringSkeleton className="h-3.5 w-2/3" />
          </div>
        ))}
      </div>
      <SkeletonPaginationBar />
    </SkeletonFrame>
  );
}
