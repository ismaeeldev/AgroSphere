import { PageHeaderSkeleton, StatGridSkeleton, ListSkeleton } from "@/components/shared/LoadingSkeleton";

export default function BillingLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs />
      <StatGridSkeleton count={3} />
      <ListSkeleton rows={4} />
    </div>
  );
}
