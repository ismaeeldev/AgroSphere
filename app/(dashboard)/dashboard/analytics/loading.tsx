import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame, SkeletonTabs } from "@/components/dashboard/skeletons";

// Mirrors the Analytics page: header, the four-tab report switcher, then the default (Cohort retention) report:
// an intro line over the 14-column retention matrix (cohort, customers, M0 to M11). Each report streams in
// behind its own Suspense + ReportSkeleton.
export default function AnalyticsLoading() {
  return (
    <SkeletonFrame className="max-w-6xl gap-6">
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <SkeletonTabs count={4} className="sm:w-[36rem]" />
      <div aria-hidden="true" className="flex flex-col gap-2">
        <ShimmeringSkeleton className="h-4 w-full max-w-xl" />
      </div>
      <TableSkeleton rows={6} cols={14} toolbar={false} />
    </SkeletonFrame>
  );
}
