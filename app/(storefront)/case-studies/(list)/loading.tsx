import { Container } from "@/components/shared/Container";
import { CardSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the case-studies page (banner, filter chips, card grid) and also covers /case-studies/[id] until it streams in.
export default function Loading() {
  return (
    <div className="min-h-svh bg-background pb-20 pt-28" role="status" aria-busy="true" aria-label="Loading case studies">
      <Container>
        <ShimmeringSkeleton className="mb-8 h-[17rem] w-full rounded-[2rem]" />
        <div className="mb-8 flex flex-wrap gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-11 w-24 rounded-full" />
          ))}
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
