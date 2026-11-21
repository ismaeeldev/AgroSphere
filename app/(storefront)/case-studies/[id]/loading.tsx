import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, TextLineSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the case-study detail: back link, chips, title, before/after stage, stat tiles, narrative + side cards.
export default function CaseStudyDetailLoading() {
  return (
    <div className="min-h-svh bg-background pb-20 pt-28" role="status" aria-busy="true" aria-label="Loading case study">
      <Container>
        <TextLineSkeleton width="w-32" />
        <div className="mt-6 flex gap-2">
          <ShimmeringSkeleton className="h-11 w-24 rounded-full" />
          <ShimmeringSkeleton className="h-11 w-20 rounded-full" />
        </div>
        <ShimmeringSkeleton className="mt-6 h-12 w-3/4 max-w-xl" />
        <ShimmeringSkeleton className="mt-8 aspect-[16/9] w-full rounded-3xl" />
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <ShimmeringSkeleton key={i} className="h-24 rounded-3xl" />
          ))}
        </div>
      </Container>
    </div>
  );
}
