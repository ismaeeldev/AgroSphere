import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// The index redirects to /crops; this only covers the brief hop and mirrors the crops card grid.
export default function DosageCalculatorIndexLoading() {
  return (
    <SkeletonFrame className="gap-4">
      <div aria-hidden="true" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <ShimmeringSkeleton key={i} className="h-32 rounded-lg" />
        ))}
      </div>
    </SkeletonFrame>
  );
}
