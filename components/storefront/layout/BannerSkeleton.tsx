import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Loading twin of PageBanner (same Container, radius, padding and mb-8) so a route's skeleton and its
// real header occupy identical space: no layout shift when the page streams in. Presentational only.
export function BannerSkeleton({ introLines = 2 }: { introLines?: 1 | 2 }) {
  return (
    <Container>
      <div className="mb-8 overflow-hidden rounded-[2rem] border bg-card px-6 py-10 sm:px-12 sm:py-14" aria-hidden="true">
        <ShimmeringSkeleton className="mb-3 h-7 w-40 max-w-full rounded-full" />
        <ShimmeringSkeleton className="h-9 w-4/5 max-w-3xl md:h-12" />
        <ShimmeringSkeleton className="mt-3 h-6 w-full max-w-2xl md:h-7" />
        {introLines === 2 && <ShimmeringSkeleton className="mt-2 h-6 w-2/3 max-w-xl md:h-7" />}
      </div>
    </Container>
  );
}
