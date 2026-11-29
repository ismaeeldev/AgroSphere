import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AuditLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <TableSkeleton rows={8} cols={4} chips={2} toolbar={false} footer />
    </div>
  );
}
