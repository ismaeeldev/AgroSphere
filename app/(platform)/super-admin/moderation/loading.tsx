import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ModerationLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-7xl" role="status" aria-label="Loading moderation queue">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <TableSkeleton rows={6} cols={7} />
    </div>
  );
}
