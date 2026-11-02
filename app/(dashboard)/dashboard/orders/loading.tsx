import { PageHeaderSkeleton, TableSkeleton } from "@/components/shared/LoadingSkeleton";

export default function OrdersLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <TableSkeleton rows={7} cols={6} />
    </div>
  );
}

