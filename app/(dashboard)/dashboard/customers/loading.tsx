import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CustomersLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <TableSkeleton rows={8} cols={5} />
    </div>
  );
}

