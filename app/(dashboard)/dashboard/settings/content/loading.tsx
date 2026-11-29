import { SettingsLoadingFrame } from "@/components/dashboard/skeletons";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors ContentEditor: page selector (label + select, max-w-xs), a note line, then the reorderable section
// rows (h-14 each, the same height the editor's own loading state uses).
export default function SettingsContentLoading() {
  return (
    <SettingsLoadingFrame tabs={5}>
      <div aria-hidden="true" className="space-y-5">
        <div className="max-w-xs space-y-1.5">
          <ShimmeringSkeleton className="h-3.5 w-10" />
          <ShimmeringSkeleton className="h-9 w-full rounded-md" />
        </div>
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
        <ShimmeringSkeleton className="h-3 w-full max-w-2xl" />
      </div>
    </SettingsLoadingFrame>
  );
}
