import { PageHeaderSkeleton, FormSkeleton, TableSkeleton, ChartSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AiSettingsLoading() {
  return (
    <div role="status" aria-busy="true" className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={5} />
      <ChartSkeleton height="h-48" />
      <TableSkeleton rows={4} cols={4} toolbar={false} />
    </div>
  );
}
