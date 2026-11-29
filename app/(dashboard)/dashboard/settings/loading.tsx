import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SettingsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="space-y-6">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

