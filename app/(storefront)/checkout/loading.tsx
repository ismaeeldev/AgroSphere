import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CheckoutLoading() {
  return (
    <div className="py-12 animate-in fade-in-50 duration-200">
      <Container>
        <div className="space-y-4 mb-8">
          <ShimmeringSkeleton className="h-8 w-56" />
          <ShimmeringSkeleton className="h-4 w-72" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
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

