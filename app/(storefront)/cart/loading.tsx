import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors CartView (relative min-h-svh bg-muted pb-32 pt-28): same top offset under the fixed navbar.
export default function CartLoading() {
  return (
    <div className="min-h-svh bg-muted pb-32 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading your cart">
      <Container>
        <ShimmeringSkeleton className="mb-8 h-44 rounded-[2rem] sm:h-56" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <div>
            <CardSkeleton />
          </div>
        </div>
      </Container>
    </div>
  );
}
