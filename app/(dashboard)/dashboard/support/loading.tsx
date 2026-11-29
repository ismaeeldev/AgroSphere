import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonChipRow, SkeletonFrame, SkeletonPaginationBar, SkeletonSearchRow, SkeletonSectionCard } from "@/components/dashboard/skeletons";

// Mirrors SupportClient: header, the max-w-2xl "Contact AgroSphere support" form card (type, subject, message,
// priority) with its send bar, then the tickets list: search, status chips, divided ticket rows (subject +
// meta, status badge) and the pagination bar.
export default function SupportLoading() {
  return (
    <SkeletonFrame className="w-full gap-8 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} className="pb-0" />
      <div className="max-w-2xl">
        <SkeletonSectionCard fields={4} />
      </div>
      <div className="flex flex-col gap-4">
        <ShimmeringSkeleton className="h-6 w-32 rounded-md" />
        <SkeletonSearchRow />
        <SkeletonChipRow count={4} />
        <div aria-hidden="true" className="divide-y overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex min-h-11 flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="space-y-1.5">
                <ShimmeringSkeleton className="h-4 w-64 max-w-full rounded-md" />
                <ShimmeringSkeleton className="h-3 w-40 rounded-md" />
              </div>
              <ShimmeringSkeleton className="h-5 w-20 rounded-full" />
            </div>
          ))}
        </div>
        <SkeletonPaginationBar />
      </div>
    </SkeletonFrame>
  );
}
