import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

// ThemeGuideline.md Section 7.5: "The 'shine' keyframe already defined in
// app/globals.css is retained for premium loading shimmer effects on skeleton
// elements" — this is the one place that promise is actually delivered, so every
// skeleton shape gets the shimmer sweep automatically rather than each future
// module hand-rolling its own. Paused automatically under prefers-reduced-motion
// via the global CSS guard, same as every other animation in the project.
function ShimmerSweep() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0 -translate-x-full animate-[shine_1.8s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/10" />
    </div>
  );
}

function ShimmeringSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton className={cn("relative overflow-hidden", className)}>
      <ShimmerSweep />
    </Skeleton>
  );
}

export function CardSkeleton() {
  return (
    <div className="rounded-2xl border bg-card overflow-hidden">
      <ShimmeringSkeleton className="h-48 w-full rounded-none" />
      <div className="p-4 space-y-3">
        <ShimmeringSkeleton className="h-4 w-3/4" />
        <ShimmeringSkeleton className="h-4 w-1/2" />
        <ShimmeringSkeleton className="h-6 w-1/3" />
      </div>
    </div>
  );
}

export function TableRowSkeleton({ columns }: { columns: number }) {
  return (
    <tr className="h-12 border-b">
      {Array.from({ length: columns }).map((_, i) => (
        <td key={i} className="px-4">
          <ShimmeringSkeleton className="h-4 w-full" />
        </td>
      ))}
    </tr>
  );
}

export function TextLineSkeleton({ width = "w-full" }: { width?: string }) {
  return <ShimmeringSkeleton className={cn("h-4", width)} />;
}
