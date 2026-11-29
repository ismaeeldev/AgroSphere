import { OperationalCardSkeleton, PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

/** Loading shape of BundleEditorClient: header with breadcrumbs, two form sections and the 20rem pricing aside. */
export function BundleEditorSkeleton({ label = "Loading bundle" }: { label?: string }) {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-4">
      <span className="sr-only">{label}</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} className="pb-0" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <OperationalCardSkeleton lines={2} className="rounded-lg p-5" />
          <OperationalCardSkeleton lines={5} className="rounded-lg p-5" />
        </div>
        <div className="flex flex-col gap-4 rounded-lg border bg-card p-5">
          <ShimmeringSkeleton className="h-4 w-36" />
          <ShimmeringSkeleton className="h-11 w-full rounded-md" />
          <ShimmeringSkeleton className="h-11 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}
