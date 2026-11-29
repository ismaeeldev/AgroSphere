import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CaseStudiesLoading() {
  return (
    <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200 motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <TableSkeleton rows={6} cols={6} chips={3} footer cards />
    </div>
  );
}

