import { Layers } from "lucide-react";
import Image from "next/image";
import { getPageSections } from "@/lib/marketing-content";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { CapabilitySection } from "@/components/marketing/CapabilitySection";

// Exact capability -> demo-link mapping per 4.3's UI Reference — do not invent different routes.
// The chatbot has no dedicated route (it's a floating widget on every storefront page per SRS);
// ?openChat=true is a forward-reference contract Module 11's chatbot widget must read and honor.
const DEMO_LINKS: Record<string, string> = {
  "storefront-theming": "https://demo.agrosphere.com/",
  "product-order-finance": "https://demo.agrosphere.com/products",
  "field-officer-network": "https://demo.agrosphere.com/field-officers",
  "rag-chatbot": "https://demo.agrosphere.com/?openChat=true",
  "image-diagnosis": "https://demo.agrosphere.com/diagnose",
};

export default async function FeaturesPage() {
  const sections = await getPageSections("features");

  if (sections.length === 0) {
    return (
      <Container className="py-24">
        <EmptyState icon={Layers} title="Features content is not yet available" />
      </Container>
    );
  }

  return (
    <>
      <div className="relative pt-32 pb-24">
        {/* Next's <Image> here, not a raw CSS background-image — the latter bypasses Next's
            automatic resize/format-negotiation entirely, serving the full ~554KB source file
            regardless of viewport (confirmed via a real network trace: this was ~12x heavier than
            any other image on the Marketing Site before this fix). */}
        <Image
          src="/images/marketing/features-hero-band.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="-z-10 object-cover"
        />
        {/* Two-layer scrim: the spec's own bottom-up from-background gradient alone left the H1
            (positioned in the upper-middle of the band) over the image's brightest, least-covered
            region — confirmed via real screenshot at both breakpoints, not just an automated
            contrast-ratio pass. A top-down layer adds coverage directly behind the text while the
            original bottom-up layer is kept for the band's lower edge blend into the page. */}
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-background/70 via-background/40 to-transparent" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-background via-background/60 to-transparent" />
        <Container className="animate-in fade-in slide-in-from-bottom-2 text-center duration-700">
          <h1 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
            Everything a modern crop-protection storefront needs
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Five real capabilities, explained in depth — explore each one yourself in the live
            demo before you commit.
          </p>
        </Container>
      </div>

      {sections.map((section, index) => (
        <CapabilitySection
          key={section.id}
          index={index}
          headline={section.headline ?? ""}
          body={section.body}
          imageUrl={section.imageUrl}
          demoHref={DEMO_LINKS[section.sectionKey] ?? "https://demo.agrosphere.com/"}
        />
      ))}
    </>
  );
}
