import { PageHeaderSkeleton, FormSkeleton } from "@/components/shared/LoadingSkeleton";

export default function LegalAcceptanceLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-5xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={3} />
    </div>
  );
}
