import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame, SkeletonSectionCard } from "@/components/dashboard/skeletons";

/**
 * Loading shape of CaseStudyEditorClient: back link + title, then the 3-column grid (2/3 narrative cards on the
 * left, the sticky summary aside on the right: before/after photos, yield metrics, status), then the full-width
 * timeline card. `isNew` differs only in the title block (new has a short static title, edit a long case title)
 * and the status card (edit carries publish actions).
 */
export function CaseStudyEditorSkeleton({ isNew, label }: { isNew: boolean; label: string }) {
  return (
    <SkeletonFrame label={label} className="max-w-6xl gap-6">
      <div aria-hidden="true" data-skeleton="header" className="space-y-2">
        <ShimmeringSkeleton className="h-5 w-28" />
        <ShimmeringSkeleton className={isNew ? "h-7 w-48" : "h-7 w-80 max-w-full"} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:items-start">
        <aside aria-hidden="true" className="space-y-6 lg:col-span-1 lg:col-start-3 lg:row-start-1">
          <div className="space-y-3 rounded-lg border bg-card p-5 ring-1 ring-border">
            <ShimmeringSkeleton className="h-4 w-36" />
            <div className="grid grid-cols-2 gap-4">
              <ShimmeringSkeleton className="aspect-square w-full rounded-lg" />
              <ShimmeringSkeleton className="aspect-square w-full rounded-lg" />
            </div>
          </div>
          <SkeletonSectionCard fields={2} className="[&>div:first-child]:hidden" />
          <div className="space-y-3 rounded-lg border bg-card p-5 ring-1 ring-border">
            <div className="flex items-center gap-2">
              <ShimmeringSkeleton className="h-4 w-14" />
              <ShimmeringSkeleton className="h-5 w-16 rounded-full" />
            </div>
            {!isNew && <ShimmeringSkeleton className="h-9 w-full rounded-md" />}
            <ShimmeringSkeleton className="h-9 w-full rounded-md" />
          </div>
        </aside>
        <div aria-hidden="true" className="space-y-6 lg:col-span-2 lg:col-start-1 lg:row-start-1">
          <SkeletonSectionCard fields={3} columns={3} className="[&>div:first-child]:hidden" />
          <SkeletonSectionCard fields={4} className="[&>div:first-child]:hidden" />
        </div>
      </div>
      <div aria-hidden="true" className="space-y-3 rounded-lg border bg-card p-5 ring-1 ring-border">
        <ShimmeringSkeleton className="h-5 w-32" />
        <ShimmeringSkeleton className="h-16 w-full rounded-md" />
        <ShimmeringSkeleton className="h-16 w-full rounded-md" />
      </div>
    </SkeletonFrame>
  );
}
