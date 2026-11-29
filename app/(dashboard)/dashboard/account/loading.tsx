import { PageHeaderSkeleton, FormSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AccountLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-4xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={4} />
      <FormSkeleton fields={3} />
    </div>
  );
}
