import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton, TextLineSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors ProductDetailsClient: pt-28 under the fixed navbar, breadcrumb row, gallery (square stage + thumbnails)
// and buy box in a 2-column grid from lg, then the information section.
export default function ProductDetailLoading() {
  return (
    <div className="min-h-svh bg-background pb-20 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading product">
      <Container>
        <TextLineSkeleton width="w-1/3" />
        <div className="mt-4 grid items-start gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-14">
          <div>
            <ShimmeringSkeleton className="aspect-square w-full rounded-3xl" />
            <div className="mt-3 flex gap-2">
              <ShimmeringSkeleton className="size-16 rounded-xl sm:size-20" />
              <ShimmeringSkeleton className="size-16 rounded-xl sm:size-20" />
              <ShimmeringSkeleton className="size-16 rounded-xl sm:size-20" />
            </div>
          </div>
          <div className="space-y-5">
            <ShimmeringSkeleton className="h-11 w-32 rounded-full" />
            <TextLineSkeleton width="w-3/4" />
            <ShimmeringSkeleton className="h-12 w-48 rounded-xl" />
            <TextLineSkeleton width="w-full" />
            <TextLineSkeleton width="w-5/6" />
            <ShimmeringSkeleton className="mt-6 h-14 w-full rounded-full" />
            <div className="grid gap-3 sm:grid-cols-3">
              <ShimmeringSkeleton className="h-24 rounded-2xl" />
              <ShimmeringSkeleton className="h-24 rounded-2xl" />
              <ShimmeringSkeleton className="h-24 rounded-2xl" />
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}
