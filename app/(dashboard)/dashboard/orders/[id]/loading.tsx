import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors OrderDetailClient: header (order number, status badge, actions), then the 3-column grid: an
// "Order actions" card and the 5-column line-items table on the left (2 cols), and the customer / shipping /
// payment summary aside on the right (sections separated by hairlines).
export default function OrderDetailLoading() {
  return (
    <SkeletonFrame className="max-w-7xl gap-6">
      <PageHeaderSkeleton hasBreadcrumbs hasActions />
      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3 lg:items-start">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <div aria-hidden="true" className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm">
            <ShimmeringSkeleton className="h-4 w-28" />
            <ShimmeringSkeleton className="h-11 w-full rounded-md sm:w-64" />
          </div>
          <div className="flex flex-col gap-2">
            <ShimmeringSkeleton className="h-5 w-24" />
            <TableSkeleton rows={3} cols={5} toolbar={false} />
          </div>
        </div>
        <aside aria-hidden="true" className="flex h-fit flex-col gap-4 rounded-lg border bg-card p-4 shadow-sm">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-1.5 border-b pb-4 last:border-b-0 last:pb-0">
              <ShimmeringSkeleton className="h-3 w-20" />
              <ShimmeringSkeleton className="h-4 w-40" />
              <ShimmeringSkeleton className="h-4 w-32" />
            </div>
          ))}
        </aside>
      </div>
    </SkeletonFrame>
  );
}
