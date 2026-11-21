import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-4">
      <span className="sr-only">Loading…</span>
      <ShimmeringSkeleton className="h-10 w-64" />
      <ShimmeringSkeleton className="h-11 w-full" />
      <ShimmeringSkeleton className="h-64 w-full" />
    </div>
  );
}
