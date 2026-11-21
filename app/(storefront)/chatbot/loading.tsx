import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the full-page ChatPanel (h-16 header, message area, 48px input row) so nothing shifts when it mounts.
export default function Loading() {
  return (
    <div className="flex h-dvh w-full flex-col bg-card" role="status" aria-busy="true" aria-label="Loading the assistant">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-4 md:px-6" aria-hidden="true">
        <ShimmeringSkeleton className="size-10 rounded-xl" />
        <ShimmeringSkeleton className="h-4 w-40 max-w-full" />
      </div>
      <div className="flex-1 space-y-4 px-4 py-5 md:px-6" aria-hidden="true">
        <ShimmeringSkeleton className="h-16 w-4/5 max-w-md rounded-2xl" />
        <ShimmeringSkeleton className="ml-auto h-10 w-1/2 max-w-xs rounded-2xl" />
        <ShimmeringSkeleton className="h-20 w-3/4 max-w-md rounded-2xl" />
      </div>
      <div className="shrink-0 border-t border-border px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:px-5" aria-hidden="true">
        <ShimmeringSkeleton className="h-12 w-full rounded-full" />
      </div>
    </div>
  );
}
