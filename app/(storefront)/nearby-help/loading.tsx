import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors NearbyHelpClient's first state ("Finding field officers..."): same shell (max-w-2xl, p-6,
// pt-28 under the fixed navbar) and the same centred card, so route loading hands over to the client
// loading state without any shift.
export default function NearbyHelpLoading() {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-2xl flex-col items-center gap-6 p-6 pt-28 animate-in fade-in-50 duration-200 motion-reduce:animate-none" role="status" aria-busy="true" aria-label="Loading nearby help">
      <div className="w-full rounded-3xl border border-border bg-card p-8 text-center shadow-xl" aria-hidden="true">
        <ShimmeringSkeleton className="mx-auto mb-6 size-20 rounded-full" />
        <ShimmeringSkeleton className="mx-auto mb-6 h-7 w-56 max-w-full" />
        <ShimmeringSkeleton className="mx-auto mb-3 h-8 w-3/4 rounded-lg" />
        <ShimmeringSkeleton className="mx-auto h-14 w-full rounded-2xl" />
      </div>
    </div>
  );
}
