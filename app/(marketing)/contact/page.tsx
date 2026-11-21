import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { ContactForm, ContactTrustPanel } from "@/components/marketing/ContactForm";

// Plain-header pattern (no atmospheric hero, solid navbar from load) matching 4.3 — this is a
// transactional, trust-sensitive page, not a Living-Storefront-framed one.
export const metadata: Metadata = withSeo("/contact", {
  title: "Contact",
  description: "Talk to the AgroSphere team about plans, onboarding and enterprise needs.",
});

export default function ContactPage() {
  return (
    <div className="pt-28 pb-16">
      <Container>
        <div className="mx-auto max-w-2xl mk-rise mk-rise-1 text-center">
          <Eyebrow className="mb-4">Contact</Eyebrow>
          <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">Talk to us</h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Questions before you sign up, or just want to talk it through? We&apos;re here.
          </p>
        </div>

        {/* Form appears FIRST when stacked on mobile (source order), trust content second —
            grid-cols-1 handles this automatically without a reorder utility. */}
        <div className="mx-auto mt-16 grid max-w-5xl mk-rise mk-rise-3 grid-cols-1 gap-12 lg:grid-cols-2">
          <ContactForm />
          <ContactTrustPanel demoUrl={tenantStoreUrl("demo")} />
        </div>
      </Container>
    </div>
  );
}
