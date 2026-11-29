import { SettingsLoadingFrame, SkeletonPreviewAside, SkeletonSaveBar } from "@/components/dashboard/skeletons";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors AppearanceEditor: one "Dashboard colors" card with three colour columns (field + match switch each),
// the save bar, and the preview aside.
export default function SettingsAppearanceLoading() {
  return (
    <SettingsLoadingFrame tabs={5}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SkeletonPreviewAside />
        <div className="space-y-5 lg:col-span-2">
          <div aria-hidden="true" data-skeleton="section-card" className="rounded-lg border bg-card shadow-xs">
            <div className="space-y-2 border-b px-5 py-4">
              <ShimmeringSkeleton className="h-5 w-40" />
              <ShimmeringSkeleton className="h-4 w-full max-w-lg" />
            </div>
            <div className="grid grid-cols-1 gap-6 p-5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="space-y-3">
                  <ShimmeringSkeleton className="h-3.5 w-28" />
                  <ShimmeringSkeleton className="h-11 w-full rounded-md md:h-9" />
                  <ShimmeringSkeleton className="h-11 w-40 rounded-md" />
                </div>
              ))}
            </div>
          </div>
          <SkeletonSaveBar />
        </div>
      </div>
    </SettingsLoadingFrame>
  );
}
