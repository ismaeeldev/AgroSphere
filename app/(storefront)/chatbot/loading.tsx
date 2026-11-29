import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the full-page ChatPanel (h-16 header with a round brand mark, a centred 3xl column, a rounded composer) so nothing shifts when it mounts.
export default function Loading() {
  return (
    <div className="flex h-dvh w-full flex-col bg-card" role="status" aria-busy="true" aria-label="Loading the assistant">
      <div className="shrink-0 border-b border-border/70" aria-hidden="true">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-3 px-4 md:px-5">
          <ShimmeringSkeleton className="size-9 rounded-full" />
          <div className="space-y-1.5">
            <ShimmeringSkeleton className="h-3.5 w-32 max-w-full" />
            <ShimmeringSkeleton className="h-3 w-44 max-w-full" />
          </div>
        </div>
      </div>
      <div className="flex-1 px-4 py-5 md:px-5" aria-hidden="true">
        <div className="mx-auto w-full max-w-3xl space-y-4">
          <ShimmeringSkeleton className="h-16 w-4/5 max-w-md rounded-2xl" />
          <ShimmeringSkeleton className="ml-auto h-10 w-1/2 max-w-xs rounded-2xl" />
          <ShimmeringSkeleton className="h-20 w-3/4 max-w-md rounded-2xl" />
        </div>
      </div>
      <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 md:px-4" aria-hidden="true">
        <div className="mx-auto w-full max-w-3xl">
          <ShimmeringSkeleton className="h-[3.25rem] w-full rounded-3xl" />
        </div>
      </div>
    </div>
  );
}
