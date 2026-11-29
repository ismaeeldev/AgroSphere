// Provisional path. In production this route group's root page serves "/" on the
// root domain (agrosphere.com, no subdomain) — see SRS 0.3a. It cannot physically
// live at app/(marketing)/page.tsx yet because (storefront)/page.tsx already claims
// "/" and there is no middleware.ts to disambiguate by hostname (that's a later,
// dedicated module — SRS 5.1.7). Move this file back to app/(marketing)/page.tsx
// once that middleware exists and rewrites root-domain "/" requests here.
import { Home } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { getPageSections } from "@/lib/marketing-content";
import { Hero } from "@/components/marketing/Hero";
import { ProductShowcase } from "@/components/marketing/ProductShowcase";
import { ProductTabs } from "@/components/marketing/ProductTabs";
import { CapabilityBento } from "@/components/marketing/CapabilityBento";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { FinalCta } from "@/components/marketing/FinalCta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { TrustSection } from "@/components/marketing/TrustSection";
import { PricingTeaser } from "@/components/marketing/PricingTeaser";
import { ProofFacts } from "@/components/marketing/landing/ProofBlocks";
import { SocialProof } from "@/components/marketing/landing/SocialProof";
import "@/components/marketing/landing/landing.css";
import { JsonLd } from "@/components/marketing/JsonLd";
import { rootDomain, schemeFor } from "@/lib/tenant-host";
import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";

// F-021: this is a preview copy of the home page (robots.txt already disallows it); it is also marked noindex so it can never compete with "/".
export const metadata: Metadata = {
  ...withSeo("/", {
    title: "Smart Crop Protection",
    description: "Branded storefronts, inventory, finance, precision dosing and AI crop diagnosis for crop-protection retailers. Month-to-month, no commission on sales.",
  }),
  robots: { index: false, follow: false },
};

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
      <Container className="pb-24 pt-32">
        <EmptyState icon={Home} titleAs="h1" title="The home page is not available yet" description="Its content has not been published. Please check back soon." />
      </Container>
    );
  }

  const demoUrl = tenantStoreUrl("demo");

  const origin = `${schemeFor()}://${rootDomain()}`;
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: "AgroSphere", url: origin, description: "A storefront platform for crop-protection retailers." },
      { "@type": "WebSite", name: "AgroSphere", url: origin },
    ],
  };

  return (
    <>
      <JsonLd data={ld} />
      <Hero headline={hero.headline ?? ""} subheadline={hero.subheadline ?? undefined} />
      <ProofFacts />
      <ProductTabs />
      <ProductShowcase demoUrl={demoUrl} />
      <CapabilityBento />
      {howItWorks && <HowItWorks />}
      {trust && <TrustSection body={trust.body} demoUrl={demoUrl} />}
      <SocialProof />
      {pricingTeaser && <PricingTeaser headline={pricingTeaser.headline} />}
      <FinalCta demoUrl={demoUrl} />
    </>
  );
}
