import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AiDocumentsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <ShimmeringSkeleton className="h-44 w-full rounded-xl" />
      <TableSkeleton rows={4} cols={6} />
    </div>
  );
}
