import { PageHeaderSkeleton, ListSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AnnouncementsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <ShimmeringSkeleton className="h-11 w-full rounded-lg" />
      <ListSkeleton rows={4} />
    </div>
  );
}
