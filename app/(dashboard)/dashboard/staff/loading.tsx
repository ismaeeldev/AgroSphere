import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function StaffLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <TableSkeleton rows={5} cols={5} chips={3} footer cards />
    </div>
  );
}

