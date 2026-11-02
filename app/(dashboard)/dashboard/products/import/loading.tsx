import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ProductImportLoading() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 animate-in fade-in-50 duration-200 motion-reduce:animate-none sm:px-6 lg:px-8">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <ShimmeringSkeleton className="h-8 w-full rounded-full" />
      <ShimmeringSkeleton className="h-44 w-full rounded-xl" />
    </div>
  );
}
