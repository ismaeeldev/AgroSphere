import Link from "next/link";
import { getPlanSummary } from "@/lib/plans";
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
export function PricingTeaser({ headline }: { headline?: string | null }) {
  const plans = getPlanSummary();

  return (
    <section className="relative overflow-hidden py-28">
      {/* Background glow behind featured card */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[500px] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 rounded-full bg-secondary/5 blur-[120px]" />

      <Container className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-secondary/30 bg-secondary/10 px-4 py-1.5 text-xs font-semibold tracking-wide uppercase text-secondary shadow-xs">
            <span className="size-1.5 rounded-full bg-secondary animate-pulse" />
            <span>Flexible SaaS Plans</span>
          </div>
          {headline ? (
            <h2 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
              {headline}
            </h2>
          ) : (
            <h2 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
              Scalable pricing built for growth
            </h2>
          )}
          <p className="mt-4 max-w-xl mx-auto text-base leading-relaxed text-muted-foreground sm:text-lg">
            Choose the tier that matches your business footprint. Upgrade, downgrade, or cancel anytime.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-7 md:grid-cols-3">
          {plans.map((plan) => (
            <div
              key={plan.tier}
              className={cn(
                "group relative flex flex-col justify-between rounded-2xl border border-border/80 bg-card/90 p-7 shadow-xs backdrop-blur-md transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl",
                plan.featured && [
                  TIER_EMPHASIS_CARD_CLASSES,
                  "border-secondary/40 shadow-lg shadow-primary/5 ring-1 ring-secondary/30",
                ]
              )}
            >
              {plan.featured && (
                <span className={cn(TIER_EMPHASIS_BADGE_CLASSES, "shadow-sm")}>Most Popular</span>
              )}

              <div>
                <h3 className="font-heading text-xl font-bold tracking-tight text-foreground">{plan.name}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl text-foreground">
                    {plan.priceLabel}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {plan.description}
                </p>
              </div>

              <div className="mt-8 border-t border-border/60 pt-6">
                <Link
                  href="/pricing"
                  className={cn(
                    "inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200",
                    plan.featured
                      ? "bg-[#2E7D32] text-white shadow-md hover:bg-[#2E7D32]/90 hover:scale-[1.02]"
                      : "border border-border bg-background hover:bg-muted hover:text-foreground"
                  )}
                >
                  View full plan details →
                </Link>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-12 text-center">
          <Link
            href="/pricing"
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-secondary hover:underline"
          >
            <span>Compare all features, take-rates &amp; specs</span>
            <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
          </Link>
        </div>
      </Container>
    </section>
  );
}
