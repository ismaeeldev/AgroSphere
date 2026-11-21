import { Container } from "@/components/shared/Container";
import { Skeleton } from "@/components/ui/skeleton";
import { BannerSkeleton } from "@/components/storefront/layout/BannerSkeleton";

// Mirrors the About page (banner, story text + photo, then a card grid) so nothing jumps when the real page replaces it.
export default function Loading() {
  return (
    <div className="min-h-svh pb-24 pt-28" role="status" aria-busy="true" aria-label="Loading the About page">
      <BannerSkeleton />
      <Container>
        <div className="grid items-center gap-10 py-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <div className="space-y-3">
            <Skeleton className="h-5 w-full motion-reduce:animate-none" />
            <Skeleton className="h-5 w-11/12 motion-reduce:animate-none" />
            <Skeleton className="h-5 w-4/5 motion-reduce:animate-none" />
            <Skeleton className="h-5 w-full motion-reduce:animate-none" />
          </div>
          <Skeleton className="aspect-[4/3] w-full rounded-[2rem] motion-reduce:animate-none" />
        </div>
        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full rounded-2xl motion-reduce:animate-none" />
          ))}
        </div>
      </Container>
    </div>
  );
}
