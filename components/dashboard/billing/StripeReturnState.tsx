import Link from "next/link";
import { CheckCircle2, Clock, AlertTriangle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StripeReturnStateKind = "complete" | "incomplete" | "error";

const COPY = {
  complete: {
    icon: CheckCircle2,
    iconClass: "text-primary",
    title: "Onboarding complete — you're ready to accept payments",
    body: "Stripe has verified your account. Customers can now check out on your storefront and payouts will go to your bank account.",
  },
  incomplete: {
    icon: Clock,
    iconClass: "text-warning",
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

// Module 8.1 — the three states of /dashboard/billing/stripe/return. Pure presentation; the page
// decides the state from a live Stripe API call. The two retry/continue actions are plain <a>
// (not next/link) because the target is a GET route handler with a side effect.
export function StripeReturnState({ state }: { state: StripeReturnStateKind }) {
  const { icon: Icon, iconClass, title, body } = COPY[state];
  return (
    <Card className="mx-auto w-full max-w-xl p-6 sm:p-8" data-testid="stripe-return-state" data-state={state}>
      <div className="flex flex-col items-start gap-4">
        <Icon className={cn("size-8", iconClass)} aria-hidden="true" />
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
        {state === "complete" ? (
          <Link href="/dashboard" className={buttonVariants()}>
            Go to Dashboard
          </Link>
        ) : (
          <div className="flex flex-wrap gap-2">
            {/* Plain <a> on purpose: GET route with a side effect; next/link would prefetch it. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/dashboard/billing/stripe/connect" className={buttonVariants()}>
              {state === "incomplete" ? "Continue Onboarding" : "Try again"}
            </a>
            <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
              Back to Dashboard
            </Link>
          </div>
        )}
      </div>
    </Card>
  );
}
