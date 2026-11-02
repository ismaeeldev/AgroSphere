import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AiDocumentsLoading() {
  return (
    <div className="flex max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <ShimmeringSkeleton className="h-44 w-full rounded-lg" />
      <TableSkeleton rows={4} cols={5} />
    </div>
  );
}
