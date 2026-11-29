import { FormSkeleton, PageHeaderSkeleton } from "@/components/shared/LoadingSkeleton";

export default function NewTenantLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 max-w-3xl flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={5} />
    </div>
  );
}
