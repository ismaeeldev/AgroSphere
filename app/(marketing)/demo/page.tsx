import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2 } from "lucide-react";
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
            <aside className="flex flex-col gap-5 rounded-3xl bg-card p-8 ring-1 ring-foreground/10 sm:p-10 lg:sticky lg:top-28">
              <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-foreground">Prefer to look around yourself?</h2>
              <p className="text-muted-foreground">
                The demo store is a real, running AgroSphere tenant. Open it and click through it the way a farmer or a store admin would.
              </p>
              <Link href={demoUrl} target="_blank" rel="noopener noreferrer" className="mk-cta group inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-action px-6 text-base font-semibold text-white shadow-md shadow-primary/15 outline-none transition-colors hover:bg-brand-action-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:w-fit">
                Open the live demo store
                <ArrowUpRight className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </Link>

              <div className="border-t border-border pt-5">
                <h3 className="text-sm font-semibold text-foreground">What a walkthrough with our team covers</h3>
                <ul className="mt-3 grid gap-2.5">
                  {["The storefront as a farmer sees it, through to checkout", "The dashboard: orders, stock, finance and staff roles", "Precision dose calculator and AI crop diagnosis", "How applying, review and going live work for you"].map((t) => (
                    <li key={t} className="flex items-start gap-2.5 text-sm leading-snug text-muted-foreground">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-secondary" aria-hidden="true" />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-secondary/10 px-3 py-1.5 text-xs font-medium text-primary-ink"><span aria-hidden="true" className="size-1.5 rounded-full bg-secondary" />We typically reply within 1 business day.</p>
              </div>

              <p className="border-t border-border pt-5 text-sm text-muted-foreground">
                Ready to apply instead? <Link href="/get-started" className="font-medium text-primary-ink underline-offset-4 hover:underline">Start your application</Link>, or see <Link href="/pricing" className="font-medium text-primary-ink underline-offset-4 hover:underline">pricing</Link>.
              </p>
            </aside>
          </div>
        </Container>
      </div>
      <FinalCta demoUrl={demoUrl} />
    </>
  );
}
