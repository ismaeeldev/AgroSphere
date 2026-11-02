import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { getApplicableSetupSteps, getSetupCompletionSignals, isChecklistFullyComplete } from "@/lib/setup-checklist";
import { dismissSetupChecklist } from "@/lib/setup-checklist-dismiss";
import { SkipSetupGuideControl } from "@/components/dashboard/setup/SkipSetupGuideControl";

// Module 6.2 (SRS 3.2) — /dashboard/setup. Always reachable via the sidebar footer's "Setup
// Guide" link regardless of dismissal state (a dismissed checklist must stay a working page, not
// become broken/unreachable) — dismissal only controls the home-page redirect/widget, never this
// page's own reachability.
export default async function SetupChecklistPage() {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  const roles = session?.user?.roles ?? [];
  if (!tenantId) return null;

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true, setupChecklistDismissedAt: true },
  });
  if (!tenant) return null;

  const signals = await getSetupCompletionSignals(tenantId);
  const steps = getApplicableSetupSteps(tenant.plan, signals);
  const completedCount = steps.filter((s) => s.isComplete).length;
  const fullyComplete = isChecklistFullyComplete(steps);

  // Unlike dashboard home (which short-circuits on setupChecklistDismissedAt before deriving
  // anything), this page ALWAYS derives live step status — it stays a working, reachable page
  // after dismissal and shows the tenant's real current progress. Dismissal is still permanent
  // here: the only write below is guarded on `!setupChecklistDismissedAt`, nothing ever clears
  // the column, and the dismiss control is hidden once dismissed. If NOT yet dismissed and every
  // applicable step is now complete, this is the concrete auto-dismiss write trigger — the same
  // dismissSetupChecklist write dashboard home uses, never a duplicate path.
  if (!tenant.setupChecklistDismissedAt && fullyComplete) {
    await dismissSetupChecklist(tenantId);
  }

  const isDismissed = Boolean(tenant.setupChecklistDismissedAt) || fullyComplete;
  const canDismiss = roles.includes("tenant_owner") || roles.includes("tenant_admin");
  const percent = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Setup Guide</h1>
        <Progress value={percent} />
        <p className="text-sm text-muted-foreground">
          {completedCount}/{steps.length} steps complete
        </p>
      </div>

      <div className="space-y-3">
        {steps.map((step) => (
          // `flex-row` is load-bearing: the shared Card base class is `flex flex-col`, and a bare
          // `flex` here does not override the direction — without it every step rendered as a
          // centered vertical stack instead of the UI Reference's horizontal row. On mobile the
          // CTA wraps onto its own line (indented under the text) so long "Go to …" labels never
          // squeeze the title/description; from `sm` up it's a single row.
          <Card key={step.key} className="flex flex-row flex-wrap items-center gap-4 rounded-lg border p-4 sm:flex-nowrap">
            <div className="shrink-0">
              {step.isComplete ? (
                <CheckCircle2 className="size-6 text-success" aria-hidden />
              ) : (
                <Circle className="size-6 text-muted-foreground" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{step.title}</p>
              <p className="text-sm text-muted-foreground">{step.description}</p>
            </div>
            <div className="w-full shrink-0 pl-10 sm:w-auto sm:pl-0">
              <Button
                variant={step.isComplete ? "ghost" : "default"}
                size="sm"
                render={<Link href={step.href} />}
                nativeButton={false}
              >
                {step.isComplete ? "View" : `Go to ${step.title}`}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {canDismiss && !isDismissed && <SkipSetupGuideControl />}
    </div>
  );
}
