"use client";

import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { STRIPE_DASHBOARD_LINK_PATH } from "@/lib/finance/route-guard";

// Module 8.1 (SRS 5.2 / 5.2.3) — persistent onboarding gate on every /dashboard/* page, rendered
// by the Dashboard layout below the topbar for tenant_owner only, while stripeOnboardingComplete
// is false. Two copy variants, split by whether a Connect account id exists at all:
//   null id            -> never started   -> "Connect Now"   (-> /api/dashboard/billing/stripe/connect)
//   id, details never submitted -> abandoned mid-onboarding -> "Connect Now" again (the connect
//                         route reuses the account and issues a fresh Account Link) - Module 8 audit M2
//   id, details submitted, complete=false -> restricted/deauthorized -> "Review Account" (-> the owner's own Stripe
//                         Express dashboard (per-account login link route), since restriction is resolved there, not through a fresh KYC link)
//
// Deviation from the spec's literal class string: the spec says `text-warning-foreground`, but in
// this theme --warning-foreground is white (oklch(1 0 0)) — white text on a 10%-tint of yellow is
// unreadable. The text uses `text-foreground` instead; the rest of the string is unchanged.
//
// Copy stays SHORT on purpose: the strip must keep its CTA visible at 390px. The fee explanation lives in the Billing "How payments work" card the action leads to.
// The action is a plain <a>, NOT next/link: the connect target is a GET route handler with a side
// effect (creates the Connect account), and next/link would prefetch it.
export function stripeBannerCopy(hasAccount: boolean, detailsSubmitted = false): { text: string; actionLabel: string; href: string; variant: string } {
  const restricted = hasAccount && detailsSubmitted;
  const resuming = hasAccount && !detailsSubmitted;
  return {
    text: restricted
      ? "Your Stripe account is not accepting payments yet. It may still be verifying, or Stripe may need something from you; the Billing page shows which."
      : resuming
        ? "Finish connecting your Stripe account to start accepting payments."
        : "Connect your Stripe account to start accepting payments.",
    actionLabel: restricted ? "Review Account" : "Connect Now",
    href: restricted ? STRIPE_DASHBOARD_LINK_PATH : "/api/dashboard/billing/stripe/connect",
    variant: restricted ? "restricted" : resuming ? "incomplete-onboarding" : "never-onboarded",
  };
}

export function StripeOnboardingBanner({
  hasAccount,
  detailsSubmitted = false,
}: {
  hasAccount: boolean;
  detailsSubmitted?: boolean;
}) {
  // Audit B11: /dashboard/billing already shows the same prompt in its Payments card.
  const pathname = usePathname();
  if (pathname === "/dashboard/billing") return null;
  const restricted = hasAccount && detailsSubmitted;
  const resuming = hasAccount && !detailsSubmitted;
  return (
    <div
      role="status"
      data-testid="stripe-onboarding-banner"
      data-variant={restricted ? "restricted" : resuming ? "incomplete-onboarding" : "never-onboarded"}
      className="flex items-center justify-between gap-3 border-b border-warning/30 bg-warning/10 px-4 py-2 text-[13px] text-foreground lg:px-8"
    >
      <p className="min-w-0">
        {restricted
          ? "Your Stripe account is not accepting payments yet. It may still be verifying, or Stripe may need something from you; the Billing page shows which."
          : resuming
            ? "Finish connecting your Stripe account to start accepting payments."
            : "Connect your Stripe account to start accepting payments."}
      </p>
      <a
        href={restricted ? STRIPE_DASHBOARD_LINK_PATH : "/api/dashboard/billing/stripe/connect"}
        className={cn(buttonVariants({ size: "xs" }), "shrink-0")}
      >
        {restricted ? "Review Account" : "Connect Now"}
      </a>
    </div>
  );
}
