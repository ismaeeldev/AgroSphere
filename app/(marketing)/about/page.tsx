import Link from "next/link";
import { ShieldCheck, ArrowRight, Users } from "lucide-react";
import { getPageSections } from "@/lib/marketing-content";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { AboutSection } from "@/components/marketing/AboutSection";

export default async function AboutPage() {
  const sections = await getPageSections("about");

  return (
    <div className="pt-28 pb-16">
      <Container>
        <h1 className="font-heading animate-in fade-in slide-in-from-bottom-2 text-center text-3xl font-extrabold tracking-tight duration-700 sm:text-4xl lg:text-5xl text-foreground">
          About AgroSphere
        </h1>
      </Container>

      {/* Reading-width constrained — narrower than the site's default max-w-7xl Container, since
          this page is prose-heavy and should read like a well-set editorial page, not a
          stretched-wide marketing block, per 4.7's UI Reference. */}
      <div className="mx-auto mt-12 max-w-3xl px-4 sm:px-6 lg:px-8">
        {sections.length === 0 ? (
          <EmptyState icon={Users} title="About page content is not yet available" />
        ) : (
          sections.map((section) => (
            <AboutSection
              key={section.id}
              headline={section.headline ?? ""}
              body={section.body}
              imageUrl={section.imageUrl}
            />
          ))
        )}

        {/* Trust-framing CTA — a distinct, visually-weighted callout, not a plain inline link
            buried in a paragraph, per 4.7's UI Reference. A single full-width callout (not a card
            in a grid) reads better with a quiet background-color shift on hover than an
            elevation/lift transform — a translate/shadow lift is a "pick me" signal appropriate
            for comparing cards side by side (Pricing, Home's PricingTeaser); here there's only one
            of these on the page, so the existing bg-muted/50 hover plus the arrow's own
            translate already carries enough affordance without adding motion that would fight the
            page's otherwise-quiet editorial register. */}
        <Link
          href="/security"
          className="group mt-6 flex items-center gap-4 rounded-2xl bg-muted/30 p-6 transition-colors hover:bg-muted/50"
        >
          <ShieldCheck className="size-8 shrink-0 text-secondary" />
          <span className="flex-1 font-medium">
            Want the technical details? Visit our Security &amp; Trust page
          </span>
          <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1" />
        </Link>
      </div>
    </div>
  );
}
