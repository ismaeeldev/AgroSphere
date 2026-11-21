import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { withSeo } from "@/lib/seo/marketing-meta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { ContactForm } from "@/components/marketing/ContactForm";
import { FinalCta } from "@/components/marketing/FinalCta";

export const metadata: Metadata = withSeo("/demo", {
  title: "Book a demo",
  description: "Ask for a live walkthrough of the AgroSphere storefront and dashboard, led by our team.",
});

export default function DemoPage() {
  const demoUrl = tenantStoreUrl("demo");
  return (
    <>
      <div className="pt-28 pb-16">
        <Container>
          <nav aria-label="Breadcrumb" className="mx-auto mb-8 max-w-5xl text-sm text-muted-foreground">
            <ol className="flex items-center gap-2">
              <li><Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Home</Link></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-foreground">Book a demo</li>
            </ol>
          </nav>
          <div className="mx-auto max-w-2xl mk-rise mk-rise-1 text-center">
            <Eyebrow className="mb-4">Book a demo</Eyebrow>
            <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">See AgroSphere with our team</h1>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
              Tell us a little about your business and we will reply by email to arrange a walkthrough of the storefront and dashboard.
            </p>
          </div>
          <div className="mx-auto mt-16 grid max-w-5xl mk-rise mk-rise-3 grid-cols-1 gap-12 lg:grid-cols-2 lg:items-start">
            <ContactForm
              topic="Demo request"
              submitLabel="Request a demo"
              messagePlaceholder="What do you sell, roughly how many products, and what would you like to see?"
            />
            <div className="flex flex-col gap-5 rounded-3xl bg-card p-8 ring-1 ring-foreground/10 sm:p-10">
              <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-foreground">Prefer to look around yourself?</h2>
              <p className="text-muted-foreground">
                The demo store is a real, running AgroSphere tenant. Open it and click through it the way a farmer or a store admin would.
              </p>
              <Link href={demoUrl} target="_blank" rel="noopener noreferrer" className="group inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary-ink underline-offset-4 hover:underline">
                Open the live demo store
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <p className="text-sm text-muted-foreground">
                Ready to apply instead? <Link href="/get-started" className="font-medium text-primary-ink underline-offset-4 hover:underline">Start your application</Link>, or see <Link href="/pricing" className="font-medium text-primary-ink underline-offset-4 hover:underline">pricing</Link>.
              </p>
            </div>
          </div>
        </Container>
      </div>
      <FinalCta demoUrl={demoUrl} />
    </>
  );
}
