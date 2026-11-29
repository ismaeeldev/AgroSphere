import { OperationalCardSkeleton, PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

/**
 * Loading shape of ProductFormClient: same 3-column grid (2/3 form sections + 1/3 images card), same section
 * padding, so nothing jumps when the real form replaces it. Used by the client (edit fetch) and the
 * new/edit route loading.tsx files.
 */
export function ProductFormSkeleton({ label = "Loading product" }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-4">
      <span className="sr-only">{label}</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <OperationalCardSkeleton lines={5} className="rounded-lg p-5" />
          <OperationalCardSkeleton lines={4} className="rounded-lg p-5" />
          <OperationalCardSkeleton lines={4} className="rounded-lg p-5" />
        </div>
        <div className="flex flex-col gap-3 rounded-lg border bg-card p-5 lg:col-span-1">
          <ShimmeringSkeleton className="h-4 w-20" />
          <div className="grid grid-cols-2 gap-2">
            <ShimmeringSkeleton className="aspect-square w-full rounded-lg" />
            <ShimmeringSkeleton className="aspect-square w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}
