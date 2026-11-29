import { ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors ProductDosageClient inside the dosage layout: view switcher (Configured / Not configured) and the
// "Add Dosage Config" button above the 4-column data table.
export default function DosageProductsLoading() {
  return (
    <SkeletonFrame className="gap-4">
      <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-3">
        <ShimmeringSkeleton className="h-11 w-56 rounded-lg" />
        <ShimmeringSkeleton className="h-9 w-44 rounded-md" />
      </div>
      <TableSkeleton rows={6} cols={5} />
    </SkeletonFrame>
  );
}
