import { CardSkeleton, PageHeaderSkeleton, StatGridSkeleton } from "@/components/shared/LoadingSkeleton";

// Mirrors the settings hub: header, 3 stat cards, the confidence-floor card, 2 link cards.
export default function DiagnosisLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <StatGridSkeleton count={3} />
      <CardSkeleton />
      <div className="grid gap-4 md:grid-cols-2">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}
