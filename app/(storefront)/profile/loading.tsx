import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ProfileLoading() {
  return (
    <div className="py-10 animate-in fade-in-50 duration-200">
      <Container>
        <div className="space-y-4 mb-8">
          <ShimmeringSkeleton className="h-8 w-48" />
          <ShimmeringSkeleton className="h-4 w-64" />
        </div>
        <div className="space-y-6 max-w-4xl">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </Container>
    </div>
  );
}

