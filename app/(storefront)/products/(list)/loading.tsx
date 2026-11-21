import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors CatalogClient: bg-muted page (pt-28 pb-20 under the fixed navbar), hero banner, category
// chip bar, then a 4-up grid of product-card skeletons (h-48 image + body, same as ProductCard).
function ProductCardSkeleton() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/80 bg-card">
      <ShimmeringSkeleton className="h-48 w-full flex-shrink-0 rounded-none" />
      <div className="flex flex-grow flex-col gap-3 border-t border-border/50 p-5">
        <ShimmeringSkeleton className="h-5 w-3/4" />
        <ShimmeringSkeleton className="h-3 w-full" />
        <ShimmeringSkeleton className="h-3 w-2/3" />
        <div className="mt-auto flex items-center justify-between gap-2 pt-4">
          <ShimmeringSkeleton className="h-6 w-20" />
          <ShimmeringSkeleton className="h-11 w-20 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export default function CatalogLoading() {
  return (
    <div className="min-h-svh bg-muted pb-20 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading products">
      <Container>
        <ShimmeringSkeleton className="mb-10 h-64 w-full rounded-[2rem] sm:h-72" />
      </Container>
      <div className="mb-10 py-3">
        <Container>
          <div className="flex gap-2 overflow-hidden p-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <ShimmeringSkeleton key={i} className="h-11 w-24 shrink-0 rounded-full md:h-10" />
            ))}
          </div>
        </Container>
      </div>
      <Container>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      </Container>
    </div>
  );
}
