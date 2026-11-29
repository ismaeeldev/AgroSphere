import { Card } from "@/components/ui/card";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors CropsClient inside the dosage layout (the layout already renders the heading and tabs): section
// heading + "Add Crop" button, then the 2/3/4-column crop card grid.
export default function DosageCropsLoading() {
  return (
    <SkeletonFrame className="gap-4">
      <div aria-hidden="true" className="flex items-center justify-between gap-2">
        <ShimmeringSkeleton className="h-6 w-16" />
        <ShimmeringSkeleton className="h-9 w-28 rounded-md" />
      </div>
      <div aria-hidden="true" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Card key={i} className="gap-3 p-4">
            <ShimmeringSkeleton className="size-8" />
            <ShimmeringSkeleton className="h-4 w-24" />
            <ShimmeringSkeleton className="h-8 w-16" />
          </Card>
        ))}
      </div>
    </SkeletonFrame>
  );
}
