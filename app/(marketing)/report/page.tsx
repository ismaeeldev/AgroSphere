import type { Metadata } from "next";
import Link from "next/link";
import { withSeo } from "@/lib/seo/marketing-meta";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { ContactForm } from "@/components/marketing/ContactForm";

// F-1672: a public route to report a counterfeit, banned or unsafe product (or any abuse of a store). It files a ticket in the platform inbox, marked
// "[Abuse report]" with a 48-hour first-response clock, so the platform can hide the product or suspend the store.
export const metadata: Metadata = withSeo("/report", {
  title: "Report abuse",
  description: "Report a counterfeit, banned or unsafe product, or abuse of an AgroSphere store. We triage every report within 48 hours.",
});

export default function ReportAbusePage() {
  return (
    <div className="pt-28 pb-16">
      <Container>
        <nav aria-label="Breadcrumb" className="mx-auto mb-8 max-w-3xl text-sm text-muted-foreground">
          <ol className="flex items-center gap-2">
            <li><Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Home</Link></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-foreground">Report abuse</li>
          </ol>
        </nav>
        <div className="mx-auto max-w-2xl mk-rise mk-rise-1 text-center">
          <Eyebrow className="mb-4">Report abuse</Eyebrow>
          <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-6xl">Report a product or a store</h1>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Tell us about a counterfeit or banned agrochemical, an unsafe product, or a store acting illegally. Include the store address (the web address of the page) and the product name. We triage every report within 48 hours and can hide the product or suspend the store.
          </p>
        </div>
        <div className="mx-auto mt-12 max-w-xl mk-rise mk-rise-3">
          <ContactForm topic="Abuse report" submitLabel="Send report" messagePlaceholder="Store address, product name, and what is wrong (for example: fake label, banned ingredient, sold without a licence)." />
        </div>
      </Container>
    </div>
  );
}
