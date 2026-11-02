import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function MarketingLoading() {
  return (
    <div className="py-16 animate-in fade-in-50 duration-200 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
      <PageHeaderSkeleton hasBreadcrumbs={false} hasActions={true} />
      <div className="mt-8 space-y-8">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

