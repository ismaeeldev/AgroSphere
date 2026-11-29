import { SettingsLoadingFrame, SkeletonSaveBar, SkeletonSectionCard } from "@/components/dashboard/skeletons";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors SeoEditor: "Search and sharing" card (page picker, title, description, image) with the save bar,
// beside the search/social preview aside.
export default function SettingsSeoLoading() {
  return (
    <SettingsLoadingFrame tabs={5}>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SkeletonSectionCard fields={4} />
          <SkeletonSaveBar />
        </div>
        <aside aria-hidden="true" className="lg:col-span-1">
          <ShimmeringSkeleton className="mb-2 h-3 w-24" />
          <div className="w-full max-w-md overflow-hidden rounded-lg border">
            <ShimmeringSkeleton className="aspect-[1.91/1] w-full rounded-none" />
            <div className="space-y-2 p-3">
              <ShimmeringSkeleton className="h-3 w-24" />
              <ShimmeringSkeleton className="h-4 w-3/4" />
              <ShimmeringSkeleton className="h-3 w-full" />
            </div>
          </div>
        </aside>
      </div>
    </SettingsLoadingFrame>
  );
}
