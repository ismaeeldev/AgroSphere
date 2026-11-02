import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { PlanTier } from "@prisma/client";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";

// Module 3.3's plan-tier-gate rendering convention, first used by Module 6.6: a HARD-gated
// Dashboard route (guardDashboardRoute's minimumPlan argument -> GuardError "plan_required")
// replaces its ENTIRE page content with this locked-preview EmptyState — never a 404, a redirect,
// or a blank page — so a tenant who follows a link or types the URL learns what the feature is
// and how to get it.
export function PlanLockedPreview({
  icon,
  featureName,
  requiredPlan,
  description,
}: {
  icon: LucideIcon;
  featureName: string;
  requiredPlan: PlanTier;
  description: string;
}) {
  const planLabel = requiredPlan.charAt(0).toUpperCase() + requiredPlan.slice(1);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center rounded-xl border border-dashed bg-card px-4 pb-8">
      <EmptyState icon={icon} title={`${featureName} is available on the ${planLabel} plan`} description={description} />
      <Button
        render={<Link href="/dashboard/billing" />}
        nativeButton={false}
        className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        See {planLabel} plan
      </Button>
    </div>
  );
}
