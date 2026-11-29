import { PageHeaderSkeleton, FormSkeleton } from "@/components/shared/LoadingSkeleton";

export default function SettingsSupportLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 w-full flex-col gap-6 animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} />
      <FormSkeleton fields={5} />
    </div>
  );
}
