import { SettingsLoadingFrame } from "@/components/dashboard/skeletons";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors PagesEditor: one divided list (max-w-2xl) with exactly four optional-page rows, each a title +
// description on the left and a switch on the right.
export default function SettingsPagesLoading() {
  return (
    <SettingsLoadingFrame tabs={5}>
      <div aria-hidden="true" className="max-w-2xl divide-y overflow-hidden rounded-lg border bg-card">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-start justify-between gap-4 p-4 sm:p-5">
            <div className="space-y-2">
              <ShimmeringSkeleton className="h-4 w-36" />
              <ShimmeringSkeleton className="h-3.5 w-64 max-w-full" />
            </div>
            <ShimmeringSkeleton className="h-6 w-11 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </SettingsLoadingFrame>
  );
}
