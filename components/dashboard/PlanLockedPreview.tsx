import Link from "next/link";
import { Lock, type LucideIcon } from "lucide-react";
import type { PlanTier } from "@prisma/client";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";

// Module 3.3's plan-tier-gate rendering convention, first used by Module 6.6: a HARD-gated
// Dashboard route (guardDashboardRoute's minimumPlan argument -> GuardError "plan_required")
// replaces its ENTIRE page content with this locked-preview EmptyState — never a 404, a redirect,
// or a blank page — so a tenant who follows a link or types the URL learns what the feature is
// and how to get it. Billing is owner-only (and MFA-gated), so only owners get the Billing link;
// everyone else is told to ask their account owner instead of being sent to a page they cannot open.
export async function PlanLockedPreview({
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
  const session = await auth().catch(() => null);
  const isOwner = session?.user?.roles?.includes("tenant_owner") ?? false;
  return (
    <section
      aria-label={`${featureName}: ${planLabel} plan required`}
      className="relative mx-auto flex w-full max-w-xl flex-col items-center gap-2 overflow-hidden rounded-xl border bg-card px-4 pb-8 pt-6 shadow-xs sm:px-8"
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-linear-to-b from-primary/10 to-transparent" />
      <span className="relative inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary-ink">
        <Lock className="size-3" aria-hidden="true" />
        {planLabel} plan
      </span>
      <EmptyState className="relative border-0 bg-transparent" icon={icon} titleAs="h2" title={`${featureName} is available on the ${planLabel} plan`} description={description} />
      {isOwner ? (
        <Button
          render={<Link href="/dashboard/billing" />}
          nativeButton={false}
          className="relative min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-9"
        >
          See {planLabel} plan
        </Button>
      ) : (
        <p className="relative max-w-sm text-center text-sm text-muted-foreground">
          Only your account owner can change the plan. Ask your account owner to upgrade to {planLabel}.
        </p>
      )}
    </section>
  );
}
