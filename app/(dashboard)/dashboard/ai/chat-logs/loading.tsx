import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors ChatLogsClient: header, feedback bar, a bordered list of conversation rows and the centred "Load more" button.
export default function AiChatLogsLoading() {
  return (
    <SkeletonFrame className="gap-6">
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={false} />
      <div aria-hidden="true" className="flex items-center justify-between gap-3.5 rounded-xl border border-border/80 bg-card/70 p-4 shadow-2xs backdrop-blur-xs">
        <ShimmeringSkeleton className="h-5 w-48 rounded-md" />
        <ShimmeringSkeleton className="h-11 w-44 rounded-lg" />
      </div>
      <ul aria-hidden="true" className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="flex items-center gap-3.5 px-3.5 py-3">
            <ShimmeringSkeleton className="size-11 rounded-lg" />
            <ShimmeringSkeleton className="size-8 rounded-lg" />
            <ShimmeringSkeleton className="h-4 w-28 rounded-md" />
            <ShimmeringSkeleton className="hidden h-4 w-32 rounded-md lg:block" />
            <ShimmeringSkeleton className="h-4 flex-1 rounded-md" />
          </li>
        ))}
      </ul>
    </SkeletonFrame>
  );
}
