import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// pt-28 clears the fixed storefront navbar exactly like the real page, so the skeleton never sits under it.
export default function Loading() {
  return (
    <div className="min-h-svh pb-20 pt-28" role="status" aria-busy="true" aria-label="Loading bundle">
      <Container>
        <ShimmeringSkeleton className="mb-6 h-4 w-40 max-w-full" />
        <div className="grid gap-8 lg:grid-cols-2">
          <ShimmeringSkeleton className="aspect-[4/3] w-full rounded-2xl" />
          <div className="space-y-4">
            <ShimmeringSkeleton className="h-9 w-3/4" />
            <ShimmeringSkeleton className="h-5 w-1/3" />
            <ShimmeringSkeleton className="h-4 w-full" />
            <ShimmeringSkeleton className="h-4 w-full" />
            <ShimmeringSkeleton className="h-4 w-2/3" />
            <ShimmeringSkeleton className="mt-4 h-12 w-48 max-w-full rounded-full" />
          </div>
        </div>
      </Container>
    </div>
  );
}
