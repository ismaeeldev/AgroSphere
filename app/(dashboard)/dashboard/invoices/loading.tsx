import { PageHeaderSkeleton, ShimmeringSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function InvoicesLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <ShimmeringSkeleton className="h-[72px] w-full rounded-lg" />
      <TableSkeleton rows={8} cols={8} chips={4} footer />
    </div>
  );
}
