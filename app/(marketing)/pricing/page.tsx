import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Accordion, AccordionItem, AccordionTrigger, AccordionPanel } from "@/components/ui/accordion";
import { getPlanSummary, getPlanFeatureRows, PLAN_DATA_VERSION } from "@/lib/plans";
import type { Metadata } from "next";

export const metadata: Metadata = {
  // Exposed as a real, inspectable <meta> tag (view-source, or any future cache-debugging
  // workflow) rather than left as an unused constant — lets a stale-CDN-cache report be checked
  // against lib/plans.ts's current PLAN_DATA_VERSION without redeploying anything.
  other: { "plan-data-version": String(PLAN_DATA_VERSION) },
};
import {
  TIER_EMPHASIS_CARD_CLASSES,
  TIER_EMPHASIS_SCALE_CLASSES,
  TIER_EMPHASIS_BADGE_CLASSES,
} from "@/lib/marketing-styles";
import { cn } from "@/lib/utils";

// Direct Prisma query, same genuinely-public unauthenticated read pattern as 4.2/4.3 — no tenant
// or platform session context here at all.
async function getPricingFaqSections() {
  return prisma.sectionContent.findMany({
    where: {
      pageKey: "pricing",
      tenantId: null,
      isVisible: true,
      publishedAt: { not: null },
    },
    orderBy: { order: "asc" },
  });
}

export default async function PricingPage() {
  const plans = getPlanSummary();
  const faqSections = await getPricingFaqSections();

  return (
    <div className="pt-28 pb-16">
      <Container>
        <div className="mx-auto max-w-2xl animate-in fade-in slide-in-from-bottom-2 text-center duration-700">
          <h1 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
            Simple, transparent pricing
          </h1>
          <p className="mt-4 text-base text-muted-foreground sm:text-lg">
            Month-to-month, no contract. Upgrade or downgrade any time.
          </p>
        </div>

        {/* Vertical rhythm here (card padding, feature-row gap, section margins) is deliberately
            tight — the Business card's full inherited-feature checklist (19 rows) makes this grid
            structurally tall, and the take-rate disclosure directly below it must stay visible
            without scrolling past the fold on a typical desktop viewport, per the UI Reference. */}
        <div className="mx-auto mt-10 grid max-w-5xl animate-in fade-in slide-in-from-bottom-4 grid-cols-1 gap-6 duration-700 md:grid-cols-3">
          {plans.map((plan) => {
            const features = getPlanFeatureRows(plan.tier);
            return (
              <div
                key={plan.tier}
                className={cn("relative", plan.featured && TIER_EMPHASIS_SCALE_CLASSES)}
              >
                {/* Badge lives OUTSIDE the Card so it isn't clipped by Card's own
                    overflow-hidden (needed for the card's rounded corners). */}
                {plan.featured && (
                  <span className={TIER_EMPHASIS_BADGE_CLASSES}>Most Popular</span>
                )}
                {/* hover:-translate-y-1 hover:shadow-lg matches the Home teaser's PricingTeaser
                    cards (components/marketing/PricingTeaser.tsx) — this full page's own cards
                    were missing the same micro-interaction, a visible inconsistency between the
                    two pages' otherwise-identical card treatment. Lives on Card itself, not the
                    outer wrapper div that carries the featured card's own md:scale-105, so the
                    two transforms compose correctly rather than fighting over one transform-origin. */}
                <Card
                  className={cn(
                    "p-5 transition-all duration-200 hover:-translate-y-1 hover:shadow-lg",
                    plan.featured ? TIER_EMPHASIS_CARD_CLASSES : "shadow-sm"
                  )}
                >
                <h2 className="font-heading text-xl font-bold tracking-tight text-foreground">{plan.name}</h2>
                <p className="mt-2 flex items-baseline gap-1">
                  <span className="font-heading text-3xl font-extrabold text-foreground sm:text-4xl">${plan.price}</span>
                  <span className="text-sm font-medium text-muted-foreground">/mo</span>
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{plan.description}</p>

                {/* Links to the CURRENT single-step /signup form (Module 1-era), not yet the
                    multi-step wizard with a plan-preselection step 4.4's guide assumes exists —
                    Module 4.5 (not yet built) is where /get-started?plan=... and its reading
                    side land. The ?plan= param is correctly formed now so 4.5's wizard works
                    end-to-end once built; today, /signup itself does not read it yet. */}
                <Button
                  variant="marketing-cta"
                  render={<Link href={`/signup?plan=${plan.tier}`} />}
                  nativeButton={false}
                  className="mt-4 w-full"
                >
                  Get Started
                </Button>

                <div className="my-4 border-t" />

                <ul className="flex flex-col gap-1.5">
                  {features.map((feature) => (
                    <li key={feature.key} className="flex items-start gap-2 text-xs leading-snug">
                      <CheckCircle2
                        className={cn(
                          "mt-0.5 size-3.5 shrink-0",
                          feature.isNew ? "text-secondary" : "text-muted-foreground"
                        )}
                      />
                      <span className={feature.isNew ? "font-medium text-foreground" : "text-muted-foreground"}>
                        {feature.label}
                      </span>
                    </li>
                  ))}
                </ul>
                </Card>
              </div>
            );
          })}
        </div>

        <p className="mx-auto mt-6 max-w-2xl text-center text-sm text-muted-foreground">
          All plans include a 0.5% platform fee on payment processing, on top of Stripe&apos;s own
          fees — see our{" "}
          <Link href="#faq" className="font-medium text-secondary hover:underline">
            Pricing FAQ ↓
          </Link>{" "}
          for details.
        </p>

        {faqSections.length > 0 && (
          <div id="faq" className="mx-auto mt-20 max-w-2xl scroll-mt-20">
            <h2 className="text-center text-2xl font-bold tracking-tight">Pricing FAQ</h2>
            <Accordion className="mt-8">
              {faqSections.map((section) => (
                <AccordionItem key={section.id} value={section.sectionKey}>
                  <AccordionTrigger>{section.headline}</AccordionTrigger>
                  <AccordionPanel>{section.body}</AccordionPanel>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        )}
      </Container>
    </div>
  );
}
