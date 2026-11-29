import Link from "next/link";
import { CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { HowPaymentsWork } from "@/components/dashboard/payments/StripeFeeInfo";

export type StripeReturnStateKind = "complete" | "verifying" | "incomplete" | "error";

const COPY = {
  complete: {
    icon: CheckCircle2,
    iconClass: "text-primary-ink",
    title: "Onboarding complete — you're ready to accept payments",
    body: "Stripe has verified your account. Customers can now check out on your storefront and payouts will go to your bank account.",
  },
  verifying: {
    icon: Clock,
    iconClass: "text-primary-ink",
    title: "Submitted — Stripe is verifying your details",
    body: "You have finished every step. Stripe is checking your information, which can take a few minutes up to a few days. There is nothing more to do; we will email you if Stripe needs anything else.",
  },
  incomplete: {
    icon: Clock,
    iconClass: "text-warning-ink",
    title: "A few more steps needed",
    body: "Stripe still needs some information before you can accept payments. Your progress is saved — pick up where you left off.",
  },
  error: {
    icon: AlertTriangle,
    iconClass: "text-destructive",
    title: "We couldn't check your Stripe account",
    body: "Something went wrong reaching Stripe, so we can't tell whether onboarding finished. This is on our side or Stripe's, not something you did. Try again in a moment.",
  },
} as const;

// Module 8.1 — the four states of /dashboard/billing/stripe/return. Pure presentation; the page
// decides the state from a live Stripe API call. The two retry/continue actions are plain <a>
// (not next/link) because the target is a GET route handler with a side effect.
export function StripeReturnState({ state }: { state: StripeReturnStateKind }) {
  const { icon: Icon, iconClass, title, body } = COPY[state];
  return (
    <Card className="mx-auto w-full max-w-xl rounded-2xl border border-border/80 bg-card/80 p-6 shadow-xs backdrop-blur-xs sm:p-8" data-testid="stripe-return-state" data-state={state} role={state === "error" ? "alert" : "status"}>
      <div className="flex flex-col items-start gap-4">
        <Icon className={cn("size-8", iconClass)} aria-hidden="true" />
        <div className="space-y-2">
          <h1 className="font-heading mb-1 text-xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
        {state !== "error" && <HowPaymentsWork className="w-full" headingLevel="h2" />}
        {state === "complete" || state === "verifying" ? (
          <Link href="/dashboard" className={buttonVariants({ className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>
            Go to Dashboard
          </Link>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            {/* Plain <a> on purpose: GET route with a side effect; next/link would prefetch it. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/dashboard/billing/stripe/connect" className={buttonVariants({ className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>
              {state === "incomplete" ? "Continue Onboarding" : "Try again"}
            </a>
            <Link href="/dashboard" className={buttonVariants({ variant: "outline", className: "rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none" })}>
              Back to Dashboard
            </Link>
          </div>
        )}
      </div>
    </Card>
  );
}
