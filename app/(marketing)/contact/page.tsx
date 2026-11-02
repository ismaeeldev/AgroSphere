import { Container } from "@/components/shared/Container";
import { ContactForm, ContactTrustPanel } from "@/components/marketing/ContactForm";

// Plain-header pattern (no atmospheric hero, solid navbar from load) matching 4.3 — this is a
// transactional, trust-sensitive page, not a Living-Storefront-framed one.
export default function ContactPage() {
  return (
    <div className="pt-28 pb-16">
      <Container>
        <div className="mx-auto max-w-2xl animate-in fade-in slide-in-from-bottom-2 text-center duration-700">
          <h1 className="font-heading text-4xl font-extrabold tracking-tight sm:text-5xl text-foreground">Talk to us</h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Questions before you sign up, or just want to talk it through? We&apos;re here.
          </p>
        </div>

        {/* Form appears FIRST when stacked on mobile (source order), trust content second —
            grid-cols-1 handles this automatically without a reorder utility. */}
        <div className="mx-auto mt-16 grid max-w-5xl animate-in fade-in slide-in-from-bottom-4 grid-cols-1 gap-12 duration-700 lg:grid-cols-2">
          <ContactForm />
          <ContactTrustPanel />
        </div>
      </Container>
    </div>
  );
}
