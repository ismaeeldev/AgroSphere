import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AgentsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={true} />
      <TableSkeleton rows={6} cols={7} />
    </div>
  );
}

