import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function DiagnosisLoading() {
  return (
    <div className="flex min-w-0 max-w-5xl flex-col gap-4 animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <TableSkeleton rows={6} cols={5} />
    </div>
  );
}

