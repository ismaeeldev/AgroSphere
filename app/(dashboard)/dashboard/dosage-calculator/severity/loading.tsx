import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { SkeletonFrame } from "@/components/dashboard/skeletons";

// Mirrors SeverityClient: one max-w-2xl card (title + description) holding exactly three severity rows
// (label + hint on the left, multiplier input and Save on the right).
export default function DosageSeverityLoading() {
  return (
    <SkeletonFrame>
      <Card aria-hidden="true" className="max-w-2xl">
        <CardHeader>
          <ShimmeringSkeleton className="h-5 w-44" />
          <ShimmeringSkeleton className="mt-2 h-4 w-full max-w-md" />
        </CardHeader>
        <CardContent>
          <div className="flex flex-col divide-y">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex min-h-[3.75rem] items-start justify-between gap-4 py-3 first:pt-0">
                <div className="space-y-2">
                  <ShimmeringSkeleton className="h-4 w-24" />
                  <ShimmeringSkeleton className="h-3 w-48" />
                </div>
                <ShimmeringSkeleton className="h-9 w-24 rounded-md" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </SkeletonFrame>
  );
}
