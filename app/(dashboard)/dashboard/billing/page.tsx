import { headers } from "next/headers";
import { accountIdColumns, accountIdHash, accountIdWhere, decryptAccountId } from "@/lib/stripe/connect-account-crypto";
import { HowPaymentsWork } from "@/components/dashboard/payments/StripeFeeInfo";
import { FeeChangeNotice } from "@/components/dashboard/payments/FeeChangeNotice";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { redirectForGuardError, redirectToLogin } from "@/lib/dashboard-page-redirect";
import { prisma } from "@/lib/prisma";
import { guardDashboardRoute, GuardError } from "@/lib/guards";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Card } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";
import { STRIPE_DASHBOARD_LINK_PATH } from "@/lib/finance/route-guard";
import { getStripe } from "@/lib/stripe/client";
import { errSummary } from "@/lib/stripe/err-summary";
import { evaluateAccount, describeDisabledReason } from "@/lib/stripe/account-status";
import { Check, ExternalLink } from "lucide-react";
import { UpgradeRequestButton } from "@/components/dashboard/billing/UpgradeRequestButton";
import { trialDaysRemaining } from "@/lib/billing/trial";
import { getLivePlanSummary } from "@/lib/billing/live-plans";
import { getPlanFeatureRows } from "@/lib/plans";
import { PlanManager } from "@/components/dashboard/billing/PlanManager";
import { PlanUsageCard } from "@/components/dashboard/billing/PlanUsageCard";
import { RequestDeletionButton } from "@/components/dashboard/billing/RequestDeletionButton";
import { RecallNoticeForm } from "@/components/dashboard/billing/RecallNoticeForm";
import { getTenantUsage } from "@/lib/billing/metering";
import type { PlanTier } from "@prisma/client";

// Module 8.1 — minimal /dashboard/billing landing page. The full Billing area (platform
// subscription, invoices) is Module 13.1; this exists now only so the sidebar's Billing link and
// the restriction e-mail's "review your account" link resolve to a real page that shows the
// payments (Stripe) connection status and the right action. tenant_owner only (SRS 3.1.1).
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ stripe?: string }> }) {
  const sp = await searchParams;
  const session = await auth();
  if (!session?.user?.id) return redirectToLogin();
  const tenantId = (await headers()).get("x-tenant-id") ?? session.user.tenantId ?? "";
  try {
    await guardDashboardRoute(["tenant_owner"], tenantId, undefined, "dashboard-billing", "GET", "/dashboard/billing"); // SRS 5.1.2: hard MFA gate on this surface
  } catch (err) {
    if (!(err instanceof GuardError)) throw err;
    return redirectForGuardError(err);
  }

  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true, pendingPlan: true, cancelAtPeriodEnd: true, currentPeriodEnd: true, trialEndsAt: true, stripeSubscriptionId: true, stripeConnectAccountId: true, stripeOnboardingComplete: true, stripeDetailsSubmitted: true },
  });
  const connected = t?.stripeOnboardingComplete === true;
  // "started" = onboarding was submitted at some point, so a non-complete state means Stripe restricted it.
  // An account id with details never submitted is an abandoned onboarding: offer Connect Now again.
  const started = Boolean(t?.stripeConnectAccountId) && t?.stripeDetailsSubmitted === true;
  const resuming = Boolean(t?.stripeConnectAccountId) && !started;

  const TIERS: PlanTier[] = ["startup", "standard", "business"];
  // Audit B12: a plan-summary failure must not take the Stripe card down with it.
  let plans: Awaited<ReturnType<typeof getLivePlanSummary>> = [];
  let plansUnavailable = false;
  try {
    plans = await getLivePlanSummary();
  } catch (err) {
    console.error("[billing] plan summary failed:", errSummary(err));
    plansUnavailable = true;
  }
  // Usage meters are supplementary: a metering failure just hides the card.
  const usage = await getTenantUsage(tenantId).catch((err) => { console.error("[billing] usage failed:", errSummary(err)); return null; });
  const currentTier: PlanTier = t?.plan ?? "startup";
  const current = plans.find((p) => p.tier === currentTier);
  const owned = new Set(getPlanFeatureRows(currentTier).map((r) => r.key));
  // What the NEXT tiers add on top of the current plan (so every "Upgrade" link elsewhere lands on something useful).
  const upgrades = TIERS.filter((x) => TIERS.indexOf(x) > TIERS.indexOf(currentTier)).map((tier) => ({
    tier,
    plan: plans.find((p) => p.tier === tier),
    added: getPlanFeatureRows(tier).filter((r) => r.isNew && !owned.has(r.key)),
  }));
  // Audit B13: why a submitted-but-not-complete account is not taking payments, read live from Stripe
  // (nothing is persisted for it). Best effort: any failure just hides the detail.
  let verifying = false;
  let restrictionNote: string | null = null;
  if (t?.stripeConnectAccountId && started && !connected) {
    try {
      const health = evaluateAccount(await getStripe().accounts.retrieve(decryptAccountId(t.stripeConnectAccountId) as string));
      verifying = health.verifying;
      restrictionNote =
        describeDisabledReason(health.disabledReason) ??
        (health.currentlyDue > 0 ? `Stripe still needs ${health.currentlyDue} item${health.currentlyDue === 1 ? "" : "s"} from you.` : null);
    } catch (err) {
      console.error("[billing] live account check failed:", errSummary(err));
    }
  }
  const readOnly = Boolean(session.user.isImpersonation);
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const pricingUrl = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${rootDomain}/pricing`;

  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader className="pb-0" title="Billing" description="Your AgroSphere plan and payments connection." breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Billing" }]} />
      {plansUnavailable && (
        <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-sm shadow-2xs backdrop-blur-xs">Plan details are temporarily unavailable. Your payments connection is shown below.</p>
      )}
      {sp.stripe === "read-only" && (
        <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-sm shadow-2xs backdrop-blur-xs">This session is read-only (impersonation), so Stripe cannot be connected from here. The store owner needs to do this.</p>
      )}
      {sp.stripe === "unavailable" && (
        <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-sm shadow-2xs backdrop-blur-xs">We could not open Stripe just now. Please try again in a minute.</p>
      )}
      <FeeChangeNotice tenantId={tenantId} />
      {/* Two columns from lg: the plan (with its upgrade options) beside the payments connection; stacked below. */}
      <div className="grid items-start gap-6 lg:grid-cols-3">
      <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
      <Card className="gap-4 rounded-xl border border-border/80 bg-card/70 p-5 shadow-2xs backdrop-blur-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-sans text-base font-semibold tracking-normal">Your plan</h2>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="font-heading text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] text-foreground">{current?.name ?? currentTier}</p>
              {current && <p className="text-sm font-medium tabular-nums text-muted-foreground">{current.priceLabel}</p>}
              <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary-ink shadow-2xs">Current plan</span>
            </div>
            {current && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{current.description}</p>}
            {t && !t.stripeSubscriptionId && t.trialEndsAt && (() => { const left = trialDaysRemaining(t.trialEndsAt, new Date()); return <p className="mt-1 text-sm font-medium text-foreground" data-testid="trial-days-left">{left && left > 0 ? `Trial: ${left} day${left === 1 ? "" : "s"} remaining. Start your monthly plan to keep your store online.` : "Your trial has ended. Start your monthly plan to avoid suspension."}</p>; })()}
          </div>
          {t && !t.stripeSubscriptionId && !readOnly && (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- plain <a>: side-effect GET route, next/link would prefetch it
            <a href="/api/dashboard/billing/subscribe" className={buttonVariants({ variant: "default", className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>Start your monthly plan</a>
          )}
          <UpgradeRequestButton currentPlanName={current?.name ?? currentTier} targetPlanName={upgrades[0] ? (upgrades[0].plan?.name ?? upgrades[0].tier) : null} hasUpgrade={upgrades.length > 0} readOnly={readOnly} />
        </div>
        {upgrades.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {upgrades.map((u) => (
              <div key={u.tier} className="rounded-xl border border-border/80 bg-muted/20 p-4 shadow-2xs backdrop-blur-xs transition-colors hover:bg-muted/30">
                <p className="text-sm font-semibold text-foreground">{u.plan?.name ?? u.tier}{u.plan ? <span className="font-normal text-muted-foreground"> · {u.plan.priceLabel}</span> : null}</p>
                <p className="mb-2 text-xs text-muted-foreground">Adds on top of {current?.name ?? currentTier}:</p>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {u.added.map((r) => (
                    <li key={r.key} className="flex items-start gap-2 text-foreground/90"><Check className="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" /><span>{r.label}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">You are on our top plan — every feature is included.</p>
        )}
        {t && t.stripeSubscriptionId && !readOnly && (
          <p className="text-sm">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- an API redirect to Stripe, not a page */}
            <a href="/api/dashboard/billing/portal" className="font-medium text-primary underline-offset-4 hover:underline">Invoices, payment method and cancellation (Stripe)</a>
          </p>
        )}
        {t && t.stripeSubscriptionId && !readOnly && <PlanManager current={t.plan} pending={t.pendingPlan} cancelAtPeriodEnd={t.cancelAtPeriodEnd} periodEnd={t.currentPeriodEnd ? t.currentPeriodEnd.toISOString() : null} hasSubscription />}
        <p className="text-xs text-muted-foreground">
          Plan changes are confirmed by the AgroSphere team (your monthly plan is billed by AgroSphere through a secure Stripe checkout; your customers&apos; payments are separate): send the request above and we will confirm the new price and start date within 1 business day.{" "}
          <a href={pricingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 rounded-sm font-medium text-primary-ink underline-offset-4 hover:underline">
            Compare all plans<ExternalLink className="size-3" aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span>
          </a>
        </p>
      </Card>
      {usage && <PlanUsageCard usage={usage} />}
      <Card className="gap-3 rounded-xl border border-border/80 bg-card/70 p-5 shadow-2xs backdrop-blur-xs">
        <h2 className="text-base font-semibold text-foreground">Your data</h2>
        <p className="text-sm text-muted-foreground">Download everything your store holds (products, customers, orders, credit notes and discount codes) as one JSON file. You can do this up to 3 times an hour, at any time, including before you leave the platform.</p>
        <div>
          <form action="/api/dashboard/orders/recall" method="get" className="flex flex-wrap items-end gap-2.5">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Recall report: lot / batch number</span>
              <input name="lot" required maxLength={60} className="min-h-11 rounded-xl border border-border/80 bg-background/80 px-3 text-sm font-medium shadow-2xs transition-colors focus:bg-background md:min-h-9" />
            </label>
            <button type="submit" className="min-h-11 rounded-xl border border-border/80 bg-background/80 px-4 text-sm font-medium shadow-2xs active:scale-95 transition-all duration-150 hover:bg-muted/40 motion-reduce:transition-none motion-reduce:transform-none md:min-h-9">Download buyers of this lot (CSV)</button>
          </form>
        </div>
        <RecallNoticeForm />
        <p>
          <a href="/api/dashboard/settings/data-export" download className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">Download my store data (JSON)</a>
        </p>
        {!readOnly && <RequestDeletionButton />}
      </Card>
      </div>
      <Card className="gap-3 rounded-xl border border-border/80 bg-card/70 p-5 shadow-2xs backdrop-blur-xs lg:col-span-1">
        <h2 className="font-sans text-base font-semibold tracking-normal">Payments (Stripe)</h2>
        <p className="text-sm text-muted-foreground">
          {connected
            ? "Your Stripe account is connected. Customers can check out and payouts go to your bank account."
            : started && verifying
              ? "Stripe is verifying the details you submitted. Payments start automatically once it finishes; nothing more is needed from you."
            : started
              ? "Your Stripe account needs attention — payments are currently disabled."
              : resuming
                ? "Finish connecting your Stripe account to start accepting payments."
                : "Connect a Stripe account to start accepting payments."}
        </p>
        {restrictionNote && !connected && !verifying && <p className="text-sm text-muted-foreground">{restrictionNote}</p>}
        <HowPaymentsWork />
        <div>
          {readOnly ? (
            <p className="text-sm text-muted-foreground">Read-only session: the store owner manages the Stripe connection.</p>
          ) : connected || started ? (
            <a href={STRIPE_DASHBOARD_LINK_PATH} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: connected ? "outline" : "default", className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>
              {connected ? "Open Stripe dashboard" : "Review Account"}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- plain <a>: side-effect GET route, next/link would prefetch it
            <a href="/api/dashboard/billing/stripe/connect" className={buttonVariants({ className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>
              Connect Now
            </a>
          )}
        </div>
      </Card>
      </div>
    </div>
  );
}

export const metadata = { title: "Billing | AgroSphere" };
