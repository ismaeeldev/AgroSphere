import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { Layers } from "lucide-react";
import Image from "next/image";
import { getPageSections } from "@/lib/marketing-content";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { FinalCta } from "@/components/marketing/FinalCta";
import type { MockView } from "@/components/marketing/mockups/ProductMock";
import { CapabilitySection } from "@/components/marketing/CapabilitySection";

// Exact capability -> demo-link mapping per 4.3's UI Reference — do not invent different routes.
// The chatbot has no dedicated route (it's a floating widget on every storefront page per SRS);
// ?openChat=true is a forward-reference contract Module 11's chatbot widget must read and honor.
export const metadata: Metadata = withSeo("/features", {
  title: "Features",
  description: "Everything a crop-protection storefront needs: branded storefront, orders and finance, field officers, AI chatbot and image diagnosis.",
});

// Demo links point at the demo tenant on the configured root domain (not a hardcoded production host).
const DEMO = tenantStoreUrl("demo");
const DEMO_LINKS: Record<string, string> = {
  "storefront-theming": `${DEMO}/`,
  "product-order-finance": `${DEMO}/products`,
  "field-officer-network": `${DEMO}/nearby-help`,
  "rag-chatbot": `${DEMO}/?openChat=true`,
  "image-diagnosis": `${DEMO}/diagnose`,
};

// Product views (sample data), keyed by CMS section. A section without a view renders text-only (never a placeholder).
// Short labels for the jump links under the intro (the section headlines are too long for chips).
const JUMP_LABELS: Record<string, string> = {
  "storefront-theming": "Storefront",
  "product-order-finance": "Orders & finance",
  "field-officer-network": "Field officers",
  "rag-chatbot": "AI chatbot",
  "image-diagnosis": "Crop diagnosis",
};

const FEATURE_VIEWS: Record<string, MockView> = {
  "storefront-theming": "storefront",
  "product-order-finance": "orders",
  "field-officer-network": "nearby",
  "rag-chatbot": "chat",
  "image-diagnosis": "diagnose",
};

// Real screenshots of the demo store (sample data), preferred over the CSS mock where the screenshot is clearly better.
const FEATURE_SHOTS: Record<string, { src: string; alt: string; url: string }> = {
  "storefront-theming": { src: "/images/marketing/real/s_home.webp", alt: "A branded AgroSphere storefront home page with hero, categories and featured products", url: "yourstore.agrosphere.shop" },
  "product-order-finance": { src: "/images/marketing/real/d_orders.webp", alt: "AgroSphere orders dashboard listing recent orders with status, customer and total", url: "yourstore.agrosphere.shop/dashboard/orders" },
  "field-officer-network": { src: "/images/marketing/real/s_nearby.webp", alt: "Map of nearby agronomists and field officers with verified badges", url: "yourstore.agrosphere.shop/nearby-help" },
  "image-diagnosis": { src: "/images/marketing/real/s_diagnose_v2.webp", alt: "AI crop diagnosis result with a detected disease, confidence score and matching store products", url: "yourstore.agrosphere.shop/diagnose" },
};

export default async function FeaturesPage() {
  const sections = await getPageSections("features");

  if (sections.length === 0) {
    return (
      <Container className="py-24">
        <EmptyState icon={Layers} title="Features content is not available yet" />
      </Container>
    );
  }

  return (
    <>
      <div className="relative isolate overflow-hidden pb-16 pt-28 sm:pt-32 lg:pb-20">
        <Image src="/images/marketing/features-hero-band.webp" alt="" fill priority sizes="100vw" className="-z-20 object-cover opacity-30" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-background/40 via-background/80 to-background" />
        <Container className="flex mk-rise mk-rise-1 flex-col items-center gap-4 text-center">
          <Eyebrow>Features</Eyebrow>
          <h1 className="font-display max-w-4xl text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">
            Everything a modern crop-protection storefront needs
          </h1>
          <p className="max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Five capabilities, explained in depth. Every screenshot below is the live demo, so you can open it and try the same thing yourself.
          </p>
          <nav aria-label="Jump to a capability" className="mt-2 max-w-3xl">
            <ul className="flex flex-wrap justify-center gap-2">
              {sections.filter((s) => JUMP_LABELS[s.sectionKey]).map((s) => (
                <li key={s.id}>
                  <a href={`#${s.sectionKey}`} className="inline-flex min-h-11 items-center rounded-full border border-border bg-background/80 px-4 text-sm font-medium text-foreground outline-none backdrop-blur-sm transition-colors hover:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring">
                    {JUMP_LABELS[s.sectionKey]}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </Container>
      </div>

      {sections.map((section, index) => (
        <CapabilitySection
          key={section.id}
          index={index}
          headline={section.headline ?? ""}
          body={section.body}
          view={FEATURE_VIEWS[section.sectionKey] ?? null}
          shot={FEATURE_SHOTS[section.sectionKey]}
          demoHref={DEMO_LINKS[section.sectionKey] ?? `${DEMO}/`}
          anchorId={section.sectionKey}
        />
      ))}
      <FinalCta demoUrl={DEMO} />
    </>
  );
}
