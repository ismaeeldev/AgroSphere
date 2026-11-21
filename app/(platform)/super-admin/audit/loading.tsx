import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function PlatformAuditLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-6xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <TableSkeleton rows={8} cols={5} />
    </div>
  );
}
