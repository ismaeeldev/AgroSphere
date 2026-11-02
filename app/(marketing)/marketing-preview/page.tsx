// Provisional path. In production this route group's root page serves "/" on the
// root domain (agrosphere.com, no subdomain) — see SRS 0.3a. It cannot physically
// live at app/(marketing)/page.tsx yet because (storefront)/page.tsx already claims
// "/" and there is no middleware.ts to disambiguate by hostname (that's a later,
// dedicated module — SRS 5.1.7). Move this file back to app/(marketing)/page.tsx
// once that middleware exists and rewrites root-domain "/" requests here.
import { getPageSections } from "@/lib/marketing-content";
import { Hero } from "@/components/marketing/Hero";
import { HowItWorksWalkthrough } from "@/components/marketing/HowItWorksWalkthrough";
import { TrustSection } from "@/components/marketing/TrustSection";
import { PricingTeaser } from "@/components/marketing/PricingTeaser";

export default async function MarketingPage() {
  const sections = await getPageSections("home");

  const hero = sections.find((s) => s.sectionKey === "hero");
  const howItWorks = sections.find((s) => s.sectionKey === "how-it-works");
  const trust = sections.find((s) => s.sectionKey === "trust");
  const pricingTeaser = sections.find((s) => s.sectionKey === "pricing-teaser");

  // Resilient to zero SectionContent rows existing (e.g. seed hasn't run in some environment) —
  // render a reasonable empty state rather than crashing on missing hero data.
  if (!hero) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        Home page content is not yet available.
      </div>
    );
  }

  return (
    <>
      <Hero headline={hero.headline ?? ""} subheadline={hero.subheadline ?? undefined} />
      {howItWorks && <HowItWorksWalkthrough />}
      {trust && <TrustSection body={trust.body} />}
      {pricingTeaser && <PricingTeaser headline={pricingTeaser.headline} />}
    </>
  );
}
