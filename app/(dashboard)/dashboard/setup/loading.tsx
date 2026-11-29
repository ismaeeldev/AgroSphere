import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SetupLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-6 max-w-4xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <CardSkeleton />
    </div>
  );
}

