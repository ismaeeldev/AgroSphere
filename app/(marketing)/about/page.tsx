import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import Link from "next/link";
import { ShieldCheck, ArrowRight, Users } from "lucide-react";
import { getPageSections } from "@/lib/marketing-content";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { FinalCta } from "@/components/marketing/FinalCta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { AboutSection } from "@/components/marketing/AboutSection";

export const metadata: Metadata = withSeo("/about", {
  title: "About",
  description: "Why AgroSphere exists and how we help agricultural input companies sell with trust.",
});

export default async function AboutPage() {
  const sections = await getPageSections("about");

  return (
    <>
    <div className="pt-28 pb-16">
      <Container className="flex mk-rise mk-rise-1 flex-col items-center gap-4 text-center">
        <Eyebrow>About</Eyebrow>
        <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">About AgroSphere</h1>
      </Container>

      {/* Reading-width constrained — narrower than the site's default max-w-7xl Container, since
          this page is prose-heavy and should read like a well-set editorial page, not a
          stretched-wide marketing block, per 4.7's UI Reference. */}
      <div className="mx-auto mt-12 max-w-4xl px-4 sm:px-6 lg:px-8">
        {sections.length === 0 ? (
          <EmptyState icon={Users} title="About page content is not available yet" />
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
          className="group mt-6 flex min-h-11 items-center gap-4 rounded-2xl bg-gradient-to-r from-secondary/15 via-secondary/5 to-transparent p-6 ring-1 ring-secondary/20 transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-300 hover:-translate-y-0.5 hover:ring-secondary/50 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ShieldCheck className="size-8 shrink-0 text-secondary" aria-hidden="true" />
          <span className="flex-1 font-medium">
            Want the technical details? Visit our Security &amp; Trust page
          </span>
          <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </div>
    <FinalCta demoUrl={tenantStoreUrl("demo")} />
    </>
  );
}
