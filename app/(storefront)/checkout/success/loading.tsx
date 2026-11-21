import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// The success page sits under the fixed navbar (pt-28), so the card is centred in the space below it.
export default function Loading() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 pb-20 pt-28" role="status" aria-busy="true" aria-label="Confirming your order">
      <div className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-8">
        <ShimmeringSkeleton className="mx-auto h-7 w-40" />
        <ShimmeringSkeleton className="mx-auto h-4 w-56 max-w-full" />
        <ShimmeringSkeleton className="h-11 w-full" />
        <ShimmeringSkeleton className="h-11 w-full" />
        <ShimmeringSkeleton className="h-11 w-full rounded-full" />
      </div>
    </div>
  );
}
