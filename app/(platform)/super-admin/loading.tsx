import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SuperAdminLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-7xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <TableSkeleton rows={6} cols={5} />
    </div>
  );
}
