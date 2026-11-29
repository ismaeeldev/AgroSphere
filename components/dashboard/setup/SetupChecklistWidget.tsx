import Link from "next/link";
import { Progress } from "@/components/ui/progress";
import { Card } from "@/components/ui/card";

// Module 6.2 (SRS 3.2) — compact dashboard-home widget. The caller (app/(dashboard)/dashboard/
// page.tsx) is solely responsible for conditionally rendering this at all: it only ever mounts
// this component while the checklist is neither complete nor dismissed, and REMOVES it entirely
// (never passes a "hidden" prop) once either condition becomes true.
export function SetupChecklistWidget({
  completedCount,
  totalCount,
}: {
  completedCount: number;
  totalCount: number;
}) {
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium">
            Setup progress — {completedCount}/{totalCount} steps complete
          </p>
          <Progress value={percent} aria-label={`Setup progress, ${completedCount} of ${totalCount} steps complete`} />
        </div>
        <Link
          href="/dashboard/setup"
          className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-primary-ink underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 outline-none rounded-sm"
        >
          Continue setup
        </Link>
      </div>
    </Card>
  );
}
