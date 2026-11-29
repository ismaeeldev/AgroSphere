import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CategoriesLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

