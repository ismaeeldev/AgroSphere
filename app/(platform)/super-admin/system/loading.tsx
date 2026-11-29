import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SystemLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-6xl flex-col gap-8">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <TableSkeleton rows={4} cols={4} toolbar={false} />
      <TableSkeleton rows={6} cols={6} toolbar={false} />
    </div>
  );
}
