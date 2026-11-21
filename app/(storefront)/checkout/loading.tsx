import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the checkout page wrapper (mx-auto max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32) and its real block heights, so the footer
// does not jump when the page streams in (SF2 measured CLS 1.36 with the old three-card skeleton). Below lg the summary is first in the
// DOM, then the payments notice, the shipping form and the pay area; from lg the summary moves to the right column.
export default function CheckoutLoading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading checkout">
      <div className="mb-6 space-y-3 lg:mb-8">
        <ShimmeringSkeleton className="h-8 w-56 max-w-full" />
        <ShimmeringSkeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8" aria-hidden="true">
        <div className="lg:order-last lg:col-span-1">
          <ShimmeringSkeleton className="h-[19rem] w-full rounded-xl" />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-2">
          <ShimmeringSkeleton className="h-[19rem] w-full rounded-2xl sm:h-56" />
          <ShimmeringSkeleton className="h-[40rem] w-full rounded-xl sm:h-[42rem]" />
          <ShimmeringSkeleton className="h-12 w-full rounded-xl" />
          <ShimmeringSkeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
