import { PageHeaderSkeleton, StatGridSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function DashboardHomeLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-7xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={true} />
      <StatGridSkeleton count={4} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

