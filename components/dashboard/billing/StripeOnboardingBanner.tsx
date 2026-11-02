import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import { STRIPE_EXPRESS_DASHBOARD_URL } from "@/lib/finance/route-guard";

// Module 8.1 (SRS 5.2 / 5.2.3) — persistent onboarding gate on every /dashboard/* page, rendered
// by the Dashboard layout below the topbar for tenant_owner only, while stripeOnboardingComplete
// is false. Two copy variants, split by whether a Connect account id exists at all:
//   null id            -> never started   -> "Connect Now"   (-> /api/dashboard/billing/stripe/connect)
//   id, details never submitted -> abandoned mid-onboarding -> "Connect Now" again (the connect
//                         route reuses the account and issues a fresh Account Link) - Module 8 audit M2
//   id, details submitted, complete=false -> restricted/deauthorized -> "Review Account" (-> Stripe's
//                         Express dashboard, since restriction is resolved there, not through a fresh KYC link)
//
// Deviation from the spec's literal class string: the spec says `text-warning-foreground`, but in
// this theme --warning-foreground is white (oklch(1 0 0)) — white text on a 10%-tint of yellow is
// unreadable. The text uses `text-foreground` instead; the rest of the string is unchanged.
//
// The action is a plain <a>, NOT next/link: the connect target is a GET route handler with a side
// effect (creates the Connect account), and next/link would prefetch it.
export function StripeOnboardingBanner({
  hasAccount,
  detailsSubmitted = false,
}: {
  hasAccount: boolean;
  detailsSubmitted?: boolean;
}) {
  const restricted = hasAccount && detailsSubmitted;
  const resuming = hasAccount && !detailsSubmitted;
  return (
    <div
      role="status"
      data-testid="stripe-onboarding-banner"
      data-variant={restricted ? "restricted" : resuming ? "incomplete-onboarding" : "never-onboarded"}
      className="flex flex-col gap-3 border border-warning/30 bg-warning/10 p-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between rounded-md mx-4 mt-4 lg:mx-6"
    >
      <p className="min-w-0">
        {restricted
          ? "Your Stripe account needs attention — payments are currently disabled."
          : resuming
            ? "Finish connecting your Stripe account to start accepting payments."
            : "Connect your Stripe account to start accepting payments."}
      </p>
      <a
        href={restricted ? STRIPE_EXPRESS_DASHBOARD_URL : "/api/dashboard/billing/stripe/connect"}
        {...(restricted ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className={cn(buttonVariants({ size: "sm" }), "shrink-0 self-start sm:self-auto")}
      >
        {restricted ? "Review Account" : "Connect Now"}
      </a>
    </div>
  );
}
