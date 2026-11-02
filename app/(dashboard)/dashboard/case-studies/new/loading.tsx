import { PageHeaderSkeleton, CardSkeleton } from "@/components/shared/LoadingSkeleton";

export default function CaseStudyEditorLoading() {
  return (
    <div className="flex flex-col gap-6 max-w-5xl animate-in fade-in-50 duration-200">
      <PageHeaderSkeleton hasBreadcrumbs={true} hasActions={true} />
      <div className="space-y-6">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    </div>
  );
}

