import { Container } from "@/components/shared/Container";
import { Skeleton } from "@/components/ui/skeleton";
import { BannerSkeleton } from "@/components/storefront/layout/BannerSkeleton";

// Mirrors PrecisionDoseClient's layout (PageBanner, progress bar, 4 step cards, result column) so the footer and content
// do not jump when the real page replaces this skeleton.
export default function Loading() {
  return (
    <div className="min-h-svh pt-28 pb-20" role="status" aria-busy="true" aria-label="Loading the dose calculator">
      <BannerSkeleton />
      <Container>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
          <div>
            <Skeleton className="mb-4 h-3 w-full rounded-full motion-reduce:animate-none" />
            <div className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className={i === 0 ? "h-64 w-full rounded-2xl motion-reduce:animate-none" : "h-16 w-full rounded-2xl motion-reduce:animate-none"} />
              ))}
            </div>
          </div>
          <Skeleton className="h-96 w-full rounded-3xl motion-reduce:animate-none" />
        </div>
      </Container>
    </div>
  );
}
