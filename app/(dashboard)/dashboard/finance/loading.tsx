import { ChartSkeleton, PageHeaderSkeleton, ShimmeringSkeleton, StatGridSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors FinanceOverviewClient + the Standard+ panels: header with the range switcher, four stat tiles
// (revenue, orders, AOV, payout), the three after-fee tiles (gross sales, Stripe fees, net to you), the revenue chart, top-products list, then the disputes (6 columns) and
// payouts (4 columns) tables that stream in on their own Suspense boundaries.
export default function FinanceLoading() {
  return (
    <SkeletonFrame className="max-w-7xl gap-8">
      <div className="flex flex-col gap-6">
        <PageHeaderSkeleton hasBreadcrumbs hasActions />
        <StatGridSkeleton count={4} />
        <StatGridSkeleton count={3} />
        <ChartSkeleton height="h-72" />
        <div aria-hidden="true" className="space-y-3 rounded-lg border bg-card p-4">
          <ShimmeringSkeleton className="h-5 w-40" />
          {Array.from({ length: 4 }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <ShimmeringSkeleton className="h-6 w-44" />
        <TableSkeleton rows={4} cols={6} />
      </div>
      <div className="flex flex-col gap-3">
        <ShimmeringSkeleton className="h-6 w-44" />
        <TableSkeleton rows={4} cols={4} />
      </div>
    </SkeletonFrame>
  );
}
