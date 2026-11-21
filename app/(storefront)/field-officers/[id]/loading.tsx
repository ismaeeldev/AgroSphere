import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function Loading() {
  return (
    <div className="min-h-svh pb-20 pt-28" role="status" aria-busy="true" aria-label="Loading field officer">
      <Container>
        <div className="flex items-center gap-4">
          <ShimmeringSkeleton className="size-20 rounded-full" />
          <div className="space-y-2">
            <ShimmeringSkeleton className="h-7 w-56 max-w-full" />
            <ShimmeringSkeleton className="h-4 w-40" />
          </div>
        </div>
        <div className="mt-8 space-y-3">
          <ShimmeringSkeleton className="h-4 w-full" />
          <ShimmeringSkeleton className="h-4 w-5/6" />
          <ShimmeringSkeleton className="h-11 w-48 rounded-full" />
        </div>
      </Container>
    </div>
  );
}
