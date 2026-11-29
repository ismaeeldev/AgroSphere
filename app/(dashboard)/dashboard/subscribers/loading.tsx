import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors SubscribersClient: header, then the shared DataTable (email / status / joined / actions) with status chips and its pagination footer.
export default function SubscribersLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6">
      <span className="sr-only">Loading subscribers</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} className="pb-0" />
      <TableSkeleton rows={6} cols={5} chips={4} footer cards />
    </div>
  );
}
