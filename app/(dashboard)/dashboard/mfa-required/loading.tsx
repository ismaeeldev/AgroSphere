import { PageHeaderSkeleton, FormSkeleton } from "@/components/shared/LoadingSkeleton";

export default function MfaRequiredLoading() {
  return (
    <div role="status" aria-busy="true" className="mx-auto flex min-w-0 max-w-2xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={2} />
    </div>
  );
}
