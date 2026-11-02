import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function NearbyHelpLoading() {
  return (
    <div className="py-8 animate-in fade-in-50 duration-200">
      <Container>
        <div className="space-y-4 mb-6">
          <ShimmeringSkeleton className="h-8 w-64" />
          <ShimmeringSkeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="relative h-[650px] w-full rounded-2xl border overflow-hidden bg-muted/30">
          <ShimmeringSkeleton className="h-full w-full rounded-none" />
        </div>
      </Container>
    </div>
  );
}

