import { PageHeaderSkeleton, StatGridSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function FinanceLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <StatGridSkeleton count={4} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <CardSkeleton />
        </div>
        <div>
          <CardSkeleton />
        </div>
      </div>
    </div>
  );
}

