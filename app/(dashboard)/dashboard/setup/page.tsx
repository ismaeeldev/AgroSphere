import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { prisma } from "@/lib/prisma";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { getApplicableSetupSteps, getSetupCompletionSignals, isChecklistFullyComplete } from "@/lib/setup-checklist";
import { getVisibleNavSections } from "@/lib/dashboard-nav";
import { dismissSetupChecklist } from "@/lib/setup-checklist-dismiss";
import { getLiveSetupItems, type LiveSetupItem } from "@/lib/dashboard-home/widgets";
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
  // SRS 3.15: /dashboard/setup is tenant_owner / tenant_admin only (dismiss control and home widget already were).
  if (!roles.includes("tenant_owner") && !roles.includes("tenant_admin")) redirect("/dashboard/403");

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
  // Steps whose target the role cannot open are shown without an action link.
  const allowedNav = new Set(getVisibleNavSections(roles, tenant.plan).map((n) => n.key));
  const STEP_NAV: Record<string, string> = {
    "connect-stripe": "billing",
    "add-first-product": "products",
    "upload-branding": "storefront-cms",
    "add-field-officer": "field-officers",
    "upload-rag-document": "ai-documents",
  };
  // Module 12.6: second section - four live-recomputed essentials (same source as the dashboard home widget).
  let liveItems: LiveSetupItem[] | null = null;
  try {
    liveItems = await getLiveSetupItems(tenantId);
  } catch {
    liveItems = null; // non-essential: the plan-based list above still renders
  }
  const percent = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 0;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Setup Guide" description="Finish these steps to get your store ready for customers." className="pb-0" />
      <div className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-foreground">Progress</span>
          <span className="tabular-nums text-muted-foreground">
            {completedCount}/{steps.length} steps complete
          </span>
        </div>
        <Progress value={percent} aria-label={`Setup progress, ${percent}% complete`} />
      </div>

      <div className="space-y-3">
        {steps.map((step) => (
          // `flex-row` is load-bearing: the shared Card base class is `flex flex-col`, and a bare
          // `flex` here does not override the direction — without it every step rendered as a
          // centered vertical stack instead of the UI Reference's horizontal row. On mobile the
          // CTA wraps onto its own line (indented under the text) so long "Go to …" labels never
          // squeeze the title/description; from `sm` up it's a single row.
          <Card key={step.key} className="flex flex-row flex-wrap items-center gap-4 rounded-lg border p-4 transition-shadow hover:shadow-sm sm:flex-nowrap">
            <div className="shrink-0">
              {step.isComplete ? (
                <CheckCircle2 className="size-6 text-success-ink" aria-hidden />
              ) : (
                <Circle className="size-6 text-muted-foreground/60" aria-hidden />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className={step.isComplete ? "font-medium text-muted-foreground" : "font-medium"}>{step.title}</p>
              <p className="text-sm text-muted-foreground">{step.description}</p>
            </div>
            {allowedNav.has(STEP_NAV[step.key] as never) && (
            <div className="w-full shrink-0 pl-10 sm:w-auto sm:pl-0">
              <Button
                variant={step.isComplete ? "ghost" : "default"}
                size="sm"
                className="min-h-11 sm:min-h-8"
                render={<Link href={step.href} />}
                nativeButton={false}
              >
                {step.isComplete ? "View" : "Set up"}
                <span className="sr-only"> {step.title}</span>
              </Button>
            </div>
            )}
          </Card>
        ))}
      </div>

      {liveItems && (
        <section aria-labelledby="live-essentials" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="live-essentials" className="text-base font-semibold text-foreground">Store essentials</h2>
            <span className="text-xs tabular-nums text-muted-foreground">{liveItems.filter((i) => i.done).length} of {liveItems.length} done</span>
          </div>
          <ul className="divide-y rounded-lg border bg-card px-4">
            {liveItems.map((i) => (
              <li key={i.key}>
                {i.done ? (
                  <p className="flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="size-4 shrink-0 text-success-ink" aria-hidden />
                    <span className="line-through">{i.label}</span>
                    <span className="sr-only">(done)</span>
                  </p>
                ) : (
                  <Link href={i.href} className="flex min-h-11 items-center gap-2 text-sm font-medium text-foreground hover:text-primary-ink">
                    <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    {i.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canDismiss && !isDismissed && <SkipSetupGuideControl />}
    </div>
  );
}
