"use client";

import { ExternalLink, Info } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { FEE_COPY, STRIPE_PRICING_URL } from "@/lib/payments/fee-copy";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Info button that opens the plain-language explanation: the fee is Stripe's, AgroSphere adds nothing. */
export function StripeFeeInfo({ className }: { className?: string }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={FEE_COPY.popoverTitle}
        className={cn(
          "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none",
          FOCUS_RING,
          className
        )}
      >
        <Info className="size-4" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className="w-80 rounded-xl border-border/80 p-4 text-sm shadow-xl backdrop-blur-md" align="start">
        <p className="font-semibold text-foreground">{FEE_COPY.popoverTitle}</p>
        <p className="mt-1.5 leading-relaxed text-muted-foreground">{FEE_COPY.popover}</p>
        <a
          href={STRIPE_PRICING_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("mt-2.5 inline-flex min-h-6 items-center gap-1 rounded-sm text-xs font-semibold text-primary underline-offset-4 hover:underline", FOCUS_RING)}
        >
          {FEE_COPY.pricingLinkText}
          <ExternalLink className="size-3" aria-hidden="true" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </PopoverContent>
    </Popover>
  );
}

/** The "How payments work" explainer with the worked example. Used on Billing and the Stripe Connect screens. */
export function HowPaymentsWork({ className, headingLevel = "h3" }: { className?: string; headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <section aria-labelledby="how-payments-work" className={cn("rounded-xl border border-border/80 bg-muted/20 p-4 shadow-2xs backdrop-blur-xs", className)}>
      <Heading id="how-payments-work" className="font-sans text-sm font-semibold tracking-normal text-foreground">
        {FEE_COPY.howTitle}
      </Heading>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
        {FEE_COPY.howSteps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="mt-3 rounded-lg border border-border/70 bg-card/80 px-3 py-2 text-sm font-medium tabular-nums text-foreground shadow-2xs">{FEE_COPY.exampleLine}</p>
      <p className="mt-2 text-xs text-muted-foreground">{FEE_COPY.noCommission}</p>
      <p className="mt-1 text-xs text-muted-foreground">{FEE_COPY.refundRule}</p>
      <a
        href={STRIPE_PRICING_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={cn("mt-2.5 inline-flex min-h-6 items-center gap-1 rounded-sm text-sm font-medium text-primary-ink underline-offset-4 hover:underline", FOCUS_RING)}
      >
        {FEE_COPY.pricingLinkText}
        <ExternalLink className="size-3" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </section>
  );
}
