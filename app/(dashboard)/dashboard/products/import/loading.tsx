import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ProductImportLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-2 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading import</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <div className="max-w-4xl space-y-6">
        <ShimmeringSkeleton className="h-8 w-full rounded-full" />
        <ShimmeringSkeleton className="h-44 w-full rounded-lg" />
      </div>
    </div>
  );
}
