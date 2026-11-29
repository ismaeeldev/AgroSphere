import { PageHeaderSkeleton, FormSkeleton } from "@/components/shared/LoadingSkeleton";

export default function ManualOrderLoading() {
  return (
    <div role="status" aria-busy="true" className="flex max-w-4xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <FormSkeleton fields={6} />
    </div>
  );
}
