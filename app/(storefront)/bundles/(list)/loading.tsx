import { Container } from "@/components/shared/Container";
import { CardSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// pt-28 clears the fixed storefront navbar exactly like the real page, so the skeleton never sits under it.
export default function Loading() {
  return (
    <div className="min-h-svh pb-20 pt-28" role="status" aria-busy="true" aria-label="Loading bundles">
      <Container>
        <div className="mb-8 space-y-3">
          <ShimmeringSkeleton className="h-8 w-56 max-w-full" />
          <ShimmeringSkeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </Container>
    </div>
  );
}
