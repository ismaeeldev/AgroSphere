import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the Reviews index: header, then the shared DataTable (product / rating / review / status / actions) with its pagination footer.
export default function ReviewsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex w-full min-w-0 flex-col gap-6">
      <span className="sr-only">Loading reviews</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} className="pb-0" />
      <TableSkeleton rows={6} cols={5} chips={3} footer cards />
    </div>
  );
}
