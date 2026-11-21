import Link from "next/link";
import { Eyebrow } from "@/components/marketing/ui";
import { CountUp, Reveal, SpotlightGroup } from "@/components/marketing/motion";
import { getLivePlanSummary } from "@/lib/billing/live-plans";
import { Container } from "@/components/shared/Container";
import { cn } from "@/lib/utils";
import {
  TIER_EMPHASIS_CARD_CLASSES,
  TIER_EMPHASIS_BADGE_CLASSES,
} from "@/lib/marketing-styles";

// Condensed 3-card summary sourced from the SAME lib/plans.ts data Module 4.4's full Pricing
// page reads from — never a separately hand-maintained copy (SRS 1.4). No per-card CTA here
// (avoids duplicating the full page's own "Get Started" buttons) — just a single link per card.
// The Standard-tier emphasis treatment is imported from lib/marketing-styles.ts, shared with the
// full Pricing page's own 3-card grid — never a second, independently hardcoded copy.
export async function PricingTeaser({ headline }: { headline?: string | null }) {
  const plans = await getLivePlanSummary();

  return (
    <section className="relative overflow-hidden py-20 lg:py-24">
      {/* Background glow behind featured card */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[500px] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 rounded-full bg-secondary/5 blur-[120px]" />

      <Container>
        <Reveal className="mx-auto mb-16 max-w-2xl text-center">
          <Eyebrow>Flexible plans</Eyebrow>
          {headline ? (
            <h2 className="font-display text-4xl font-semibold leading-[1.1] tracking-[-0.015em] sm:text-5xl text-foreground">
              {headline}
            </h2>
          ) : (
            <h2 className="font-display text-4xl font-semibold leading-[1.1] tracking-[-0.015em] sm:text-5xl text-foreground">
              Scalable pricing built for growth
            </h2>
          )}
          <p className="mt-4 max-w-xl mx-auto text-base leading-relaxed text-muted-foreground sm:text-lg">
            Choose the tier that matches your business footprint. Upgrade, downgrade, or cancel anytime.
          </p>
        </Reveal>

        <SpotlightGroup className="grid grid-cols-1 gap-7 md:grid-cols-3">
          {plans.map((plan, i) => (
            <Reveal key={plan.tier} delay={(i + 1) as 1 | 2 | 3} className="h-full">
            <div
              className={cn(
                "mk-card group relative flex h-full flex-col justify-between rounded-2xl border border-border/80 bg-gradient-to-b from-card to-muted/40 p-7 shadow-sm shadow-primary/5",
                plan.featured && [
                  TIER_EMPHASIS_CARD_CLASSES,
                  "border-transparent bg-gradient-to-br from-primary-glass via-primary-glass to-primary text-primary-foreground shadow-[0_40px_80px_-35px_rgba(15,61,28,0.8)] md:-my-3 md:py-10",
                ]
              )}
            >
              {plan.featured && (
                <span className={cn(TIER_EMPHASIS_BADGE_CLASSES, "shadow-sm")}>Most popular</span>
              )}

              <div>
                <h3 className={cn("font-display text-2xl font-semibold tracking-tight", plan.featured ? "text-primary-foreground" : "text-foreground")}>{plan.name}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className={cn("font-display text-5xl font-semibold tracking-[-0.03em] tabular-nums sm:text-6xl", plan.featured ? "text-primary-foreground" : "text-foreground")}>
                    {(() => {
                      const m = /^\$(\d+)(.*)$/.exec(plan.priceLabel);
                      return m ? (<><CountUp to={Number(m[1])} prefix="$" /><span className={cn("ml-1 font-sans text-base font-medium tracking-normal", plan.featured ? "text-primary-foreground/70" : "text-muted-foreground")}>{m[2]}</span></>) : plan.priceLabel;
                    })()}
                  </span>
                </div>
                <p className={cn("mt-3 text-sm leading-relaxed", plan.featured ? "text-primary-foreground/80" : "text-muted-foreground")}>
                  {plan.description}
                </p>
              </div>

              <div className={cn("mt-8 border-t pt-6", plan.featured ? "border-white/15" : "border-border/60")}>
                <Link
                  href="/pricing"
                  className={cn(
                    "inline-flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.97]",
                    plan.featured
                      ? "mk-cta bg-primary-foreground text-primary-glass shadow-md hover:bg-primary-foreground/90"
                      : "border border-border bg-background hover:bg-muted hover:text-foreground"
                  )}
                >
                  View full plan details →
                </Link>
              </div>
            </div>
            </Reveal>
          ))}
        </SpotlightGroup>

        <div className="mt-12 text-center">
          <Link
            href="/pricing"
            className="group inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span>Compare all features &amp; specs</span>
            <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0">→</span>
          </Link>
        </div>
      </Container>
    </section>
  );
}
