import { Container } from "@/components/shared/Container";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the order detail page: back link + header, then the tracking card beside the items card (pt-28 pb-20).
// min-h keeps the footer below the first screen in BOTH states (a real order is 1500-2200px tall, a skeleton 800-1100px: the footer used to jump into view, live 0.0125 @1440).
// Shared by loading.tsx and not-found.tsx: the not-found state renders this same box (invisible) under its message, so the footer
// cannot move when the skeleton is replaced by "order not found" (SF-B-06).
export function OrderDetailSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`min-h-[calc(100svh+6rem)] pb-20 pt-28 lg:pt-32 ${className}`} aria-hidden={className ? true : undefined}>
      <Container>
        <ShimmeringSkeleton className="h-6 w-24" />
        <div className="mt-4 space-y-2">
          <ShimmeringSkeleton className="h-4 w-40" />
          <ShimmeringSkeleton className="h-9 w-64" />
        </div>
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8" aria-hidden="true">
          <ShimmeringSkeleton className="h-80 w-full rounded-2xl lg:col-span-1" />
          <div className="flex flex-col gap-6 lg:col-span-2">
            <ShimmeringSkeleton className="h-72 w-full rounded-2xl" />
            <ShimmeringSkeleton className="h-40 w-full rounded-2xl" />
          </div>
        </div>
      </Container>
    </div>
  );
}
