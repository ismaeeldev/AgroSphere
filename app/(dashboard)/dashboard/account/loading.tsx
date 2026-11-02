import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function AccountLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-4xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={false} />
      <div className="space-y-6">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

