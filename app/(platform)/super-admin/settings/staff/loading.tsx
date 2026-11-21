import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function StaffSettingsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <TableSkeleton rows={5} cols={4} />
    </div>
  );
}
