import Link from "next/link";
import { ProductFrame } from "@/components/marketing/ProductFrame";
import { CheckCircle2, Check } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { cachedRead } from "@/lib/marketing-cache";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { FaqAccordion } from "@/components/marketing/FaqAccordion";
import { Reveal } from "@/components/marketing/motion";
import { Eyebrow } from "@/components/marketing/ui";
import { cn } from "@/lib/utils";
import { defaultSections } from "@/lib/marketing-content";
import { getLivePlanSummary, getLiveTierFeatures } from "@/lib/billing/live-plans";
import { getPlanFeatureRows, PLAN_DATA_VERSION } from "@/lib/plans";
import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";

export const metadata: Metadata = withSeo("/pricing", {
  title: "Pricing",
  description: "Simple, transparent AgroSphere pricing: Startup, Standard and Business plans for crop-protection storefronts.",
  // Exposed as a real, inspectable <meta> tag (view-source, or any future cache-debugging
  // workflow) rather than left as an unused constant — lets a stale-CDN-cache report be checked
  // against lib/plans.ts's current PLAN_DATA_VERSION without redeploying anything.
  other: { "plan-data-version": String(PLAN_DATA_VERSION) },
});

// Direct Prisma query, same genuinely-public unauthenticated read pattern as 4.2/4.3 — no tenant
// or platform session context here at all.
async function getPricingFaqSections() {
  try {
    return await cachedRead("pricing:faq", () => prisma.sectionContent.findMany({
      where: {
        pageKey: "pricing",
        tenantId: null,
        isVisible: true,
        publishedAt: { not: null },
      },
      orderBy: { order: "asc" },
    }));
  } catch (err) {
    // A DB timeout must never fail the (pre)render or show an error page: fall back to the built-in FAQ copy.
    console.warn(`[pricing] FAQ read failed, serving built-in default content: ${err instanceof Error ? err.message : "unknown error"}`);
    return defaultSections("pricing");
  }
}

const TIER_ORDER = ["startup", "standard", "business"] as const;
const TIER_NAME: Record<string, string> = { startup: "Startup", standard: "Standard", business: "Business" };

/** Limit text for a tier, from the live feature matrix. */

export default async function PricingPage() {
  const [plans, tiers] = await Promise.all([cachedRead("pricing:plans", () => getLivePlanSummary()), cachedRead("pricing:tiers", () => getLiveTierFeatures())]);
  const limitFor = (tier: string, prefix: "Staff seats" | "Storage" | "Custom pages") => (prefix === "Staff seats" ? tiers[tier as keyof typeof tiers].staffSeats : prefix === "Custom pages" ? tiers[tier as keyof typeof tiers].customPages : tiers[tier as keyof typeof tiers].storage);
  const faqSections = await getPricingFaqSections();
  // Comparison rows = every feature the top plan has, minus the per-tier limit rows (shown separately below).
  const allFeatures = getPlanFeatureRows("business").filter((r) => r.key !== "staff-seats" && r.key !== "storage");
  const priceText = (n: number) => (Number.isFinite(n) ? `$${Number.isInteger(n) ? n : n.toFixed(2)}` : "Custom");
  const tierIndex = (t: string) => TIER_ORDER.indexOf(t as (typeof TIER_ORDER)[number]);

  return (
    <div className="pb-24 pt-28 sm:pt-32">
      <Container>
        <div className="mx-auto flex max-w-4xl mk-rise mk-rise-1 flex-col items-center gap-4 text-center">
          <Eyebrow>Pricing</Eyebrow>
          <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">Simple, transparent pricing</h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">Month-to-month, no contract. Upgrade or downgrade any time.</p>
        </div>

        <div className="mx-auto mt-14 grid max-w-6xl grid-cols-1 items-stretch gap-6 md:grid-cols-3 md:grid-rows-[repeat(8,auto)] md:gap-y-0">
          {plans.length === 0 && (
            <p role="status" className="col-span-full rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
              Plan details are not available right now. Please refresh in a moment or <Link href="/contact" className="font-medium text-primary-ink underline-offset-4 hover:underline">contact us</Link>.
            </p>
          )}
          {plans.map((plan) => {
            const previous = TIER_ORDER[tierIndex(plan.tier) - 1];
            const added = allFeatures.filter((f) => tiers[plan.tier as keyof typeof tiers].enabled.has(f.key) && !(previous && tiers[previous].enabled.has(f.key)));
            const featured = plan.featured;
            return (
              <Reveal key={plan.tier} delay={(tierIndex(plan.tier) + 1) as 1 | 2 | 3} className="h-full md:row-span-8 md:grid md:grid-rows-subgrid">
              <div
                className={cn(
                  "mk-card relative flex h-full flex-col rounded-3xl p-8 md:row-span-8 md:grid md:grid-rows-subgrid md:gap-y-0 md:p-6 lg:p-8",
                  featured
                    ? "bg-primary-glass text-primary-foreground shadow-[0_40px_80px_-35px_rgba(15,61,28,0.8)] md:-my-3 md:py-11 lg:py-11"
                    : "bg-card text-foreground ring-1 ring-foreground/10 transition-shadow duration-300 hover:shadow-[0_30px_60px_-35px_rgba(16,64,32,0.35)] motion-reduce:transition-none"
                )}
              >
                {featured && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl"><div className="absolute -right-16 -top-24 size-64 rounded-full bg-accent/15 blur-3xl" /></div>
                )}
                {featured && (
                  <span className="absolute -top-3 left-8 rounded-full bg-accent px-3 py-1 text-xs font-bold uppercase tracking-wider text-accent-foreground">Most popular</span>
                )}
                <h2 className="font-display text-2xl font-semibold tracking-[-0.005em]">{plan.name}</h2>
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-display text-5xl font-semibold leading-none tracking-[-0.03em] lg:text-6xl">{priceText(plan.price)}</span>
                  {Number.isFinite(plan.price) && <span className={cn("whitespace-nowrap text-sm font-medium", featured ? "text-primary-foreground/70" : "text-muted-foreground")}>/ month</span>}
                </p>
                <p className={cn("mt-4 min-h-[3.5rem] text-sm leading-relaxed", featured ? "text-primary-foreground/80" : "text-muted-foreground")}>{plan.description}</p>

                {/* /get-started is the multi-step signup wizard (Module 4.5); it reads ?plan= to pre-select the tier. */}
                <Button
                  render={<Link href={`/get-started?plan=${plan.tier}`} />}
                  nativeButton={false}
                  className={cn(
                    "mk-cta mt-6 h-12 min-h-11 w-full rounded-full text-base font-semibold",
                    featured ? "bg-primary-foreground text-primary-glass hover:bg-primary-foreground/90" : "bg-brand-action text-white hover:bg-brand-action-hover"
                  )}
                >
                  Apply for {plan.name}
                </Button>

                <div className={cn("my-7 border-t", featured ? "border-primary-foreground/15" : "border-border")} />

                <p className={cn("mb-3 text-xs font-semibold uppercase tracking-wider", featured ? "text-primary-foreground/70" : "text-muted-foreground")}>
                  {previous ? `Everything in ${TIER_NAME[previous]}, plus` : "What you get"}
                </p>
                <ul className="flex flex-1 flex-col gap-3">
                  {added.map((feature) => (
                    <li key={feature.key} className="flex items-start gap-2.5 text-sm leading-snug">
                      <CheckCircle2 className={cn("mt-0.5 size-4 shrink-0", featured ? "text-accent" : "text-secondary")} aria-hidden="true" />
                      <span>{feature.label}</span>
                    </li>
                  ))}
                </ul>
                <p className={cn("mt-6 border-t pt-4 text-xs", featured ? "border-primary-foreground/15 text-primary-foreground/65" : "border-border text-muted-foreground")}>
                  Staff seats: {limitFor(plan.tier, "Staff seats")} &middot; Storage: {limitFor(plan.tier, "Storage")} &middot; Custom pages: {limitFor(plan.tier, "Custom pages")}
                </p>
              </div>
              </Reveal>
            );
          })}
        </div>

        {/* F-017: prices are what the store pays AgroSphere; say how tax works. */}
        <p className="mx-auto mt-8 max-w-2xl text-center text-xs text-muted-foreground">Prices are in US dollars per month. Any sales tax or VAT that applies to your subscription is added on your invoice.</p>
        <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-muted-foreground">
          No commission on your sales, on any plan. Stripe&apos;s card processing fee (about 2.9% + 30c) is passed through at cost, with no mark-up. You only pay your monthly plan. See the{" "}
          <Link href="#faq" className="font-medium text-primary-ink underline-offset-4 hover:underline">
            pricing FAQ
          </Link>{" "}
          for details.
        </p>

        <section className="mx-auto mt-24 grid max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-12" aria-labelledby="glimpse-title">
          <div>
            <h2 id="glimpse-title" className="font-display text-2xl font-semibold tracking-[-0.01em] text-foreground sm:text-3xl">Finance and orders in one place</h2>
            <p className="mt-3 text-muted-foreground">Every plan includes a finance view. Standard and Business add refunds, disputes and payout reconciliation to it.</p>
          </div>
          <div>
            <ProductFrame src="/images/marketing/real/d_finance.webp" alt="AgroSphere finance dashboard with revenue, payouts and fees for a demo store" url="yourstore.agrosphere.shop/dashboard/finance" sizes="(min-width: 1024px) 600px, 92vw" />
            <p className="mt-3 text-center text-xs text-muted-foreground">Screenshot of a demo store with sample data.</p>
          </div>
        </section>

        <section className="mx-auto mt-24 max-w-5xl" aria-labelledby="compare-title">
          <div className="flex flex-col items-center gap-3 text-center">
            <Eyebrow>Side by side</Eyebrow>
            <h2 id="compare-title" className="font-display text-3xl font-semibold tracking-[-0.02em] text-foreground sm:text-5xl">
              Compare every feature
            </h2>
            <p className="max-w-lg text-muted-foreground">Every plan starts with a full storefront. Higher tiers add finance, field and AI tooling.</p>
          </div>
          <div role="region" aria-label="Plan comparison table, scrolls horizontally" tabIndex={0} className="relative outline-none focus-visible:ring-2 focus-visible:ring-ring mt-10 overflow-x-auto rounded-3xl bg-card shadow-[0_24px_60px_-40px_rgba(16,64,32,0.35)] ring-1 ring-foreground/10">
            <table className="w-full border-collapse bg-card text-sm sm:min-w-[34rem]">
              <caption className="sr-only">Feature comparison across the Startup, Standard and Business plans</caption>
              <thead>
                <tr className="border-b bg-muted text-left">
                  <th scope="col" className="sticky left-0 bg-muted px-3 py-4 font-semibold sm:px-5">Feature</th>
                  {plans.map((p) => (
                    <th key={p.tier} scope="col" className={cn("w-[3.9rem] px-0.5 py-4 text-center text-xs font-semibold sm:w-auto sm:px-4 sm:text-sm", p.featured && "bg-primary-glass text-primary-foreground")}>
                      <span className="block font-display text-[11px] leading-tight sm:text-base">{p.name}</span>
                      <span className={cn("hidden text-xs font-normal sm:block", p.featured ? "text-primary-foreground/75" : "text-muted-foreground")}>{priceText(p.price)} / mo</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allFeatures.map((f) => (
                  <tr key={f.key} className="border-b transition-colors last:border-0 hover:bg-muted/50">
                    <th scope="row" className="sticky left-0 bg-card px-3 py-3 text-left text-xs font-normal text-foreground/90 sm:px-5 sm:text-sm">{f.label}</th>
                    {plans.map((p) => {
                      const included = tiers[p.tier as keyof typeof tiers].enabled.has(f.key);
                      return (
                        <td key={p.tier} className={cn("px-1 py-3 text-center sm:px-4", p.featured && "bg-primary/5")}>
                          {included ? (
                            <>
                              <span className="mx-auto flex size-6 items-center justify-center rounded-full bg-secondary/10"><Check className="size-3.5 text-secondary" strokeWidth={3} aria-hidden="true" /></span>
                              <span className="sr-only">Included</span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true" className="text-muted-foreground">&mdash;</span>
                              <span className="sr-only">Not included</span>
                            </>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="border-b bg-muted last:border-0">
                  <th scope="row" className="sticky left-0 bg-muted px-3 py-3 text-left text-xs font-medium text-foreground/90 sm:px-5 sm:text-sm">Commission on sales</th>
                  {plans.map((p) => (
                    <td key={p.tier} className="px-1 py-3 text-center text-xs font-medium sm:px-4 sm:text-sm">None</td>
                  ))}
                </tr>
                <tr className="border-b bg-muted last:border-0">
                  <th scope="row" className="sticky left-0 bg-muted px-3 py-3 text-left text-xs font-medium text-foreground/90 sm:px-5 sm:text-sm">Card fee (Stripe, at cost)</th>
                  {plans.map((p) => (
                    <td key={p.tier} className="px-1 py-3 text-center text-[10px] font-medium leading-tight sm:px-4 sm:text-sm">~2.9% + 30c</td>
                  ))}
                </tr>
                {(["Staff seats", "Storage", "Custom pages"] as const).map((label) => (
                  <tr key={label} className="border-b bg-muted last:border-0">
                    <th scope="row" className="sticky left-0 bg-muted px-3 py-3 text-left text-xs font-medium text-foreground/90 sm:px-5 sm:text-sm">{label}</th>
                    {plans.map((p) => (
                      <td key={p.tier} className="px-1 py-3 text-center text-[11px] font-medium leading-tight sm:px-4 sm:text-sm">{limitFor(p.tier, label)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {faqSections.length > 0 && (
          <div id="faq" className="mx-auto mt-28 grid max-w-5xl scroll-mt-24 grid-cols-1 gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div className="flex flex-col items-center gap-3 text-center lg:items-start lg:text-left">
              <Eyebrow>Questions</Eyebrow>
              <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] sm:text-5xl">Pricing FAQ</h2>
              <p className="max-w-sm text-muted-foreground">Still unsure which plan fits? <Link href="/contact" className="font-medium text-primary-ink underline-offset-4 hover:underline">Talk to us</Link>.</p>
            </div>
            <FaqAccordion
              className="self-start rounded-2xl bg-card px-6 ring-1 ring-foreground/10"
              items={faqSections.map((section) => ({ id: section.sectionKey, question: section.headline, answer: section.body }))}
            />
          </div>
        )}

        <div className="relative mx-auto mt-28 max-w-5xl overflow-hidden rounded-3xl bg-primary-glass px-6 py-14 text-center text-primary-foreground sm:px-12">
          <div aria-hidden="true" className="pointer-events-none absolute -left-20 -top-24 size-72 rounded-full bg-accent/15 blur-3xl" />
          <h2 className="relative font-display text-3xl font-semibold tracking-[-0.02em] text-balance sm:text-4xl">Apply to start selling</h2>
          <p className="relative mx-auto mt-3 max-w-md text-primary-foreground/80">Pick a plan and apply. Our team reviews every application (usually within 5 business days) before your store goes live; nothing is charged to apply.</p>
          <Button render={<Link href="/get-started?plan=standard" />} nativeButton={false} className="mk-cta relative mt-7 h-12 min-h-11 rounded-full bg-primary-foreground px-8 text-base font-semibold text-primary-glass hover:bg-primary-foreground/90">Get started</Button>
        </div>
      </Container>
    </div>
  );
}
