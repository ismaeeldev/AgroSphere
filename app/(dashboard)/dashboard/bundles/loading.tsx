import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function BundlesLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-4">
      <span className="sr-only">Loading bundles</span>
      <PageHeaderSkeleton className="pb-0" />
      <TableSkeleton rows={6} cols={4} chips={3} footer cards />
    </div>
  );
}
