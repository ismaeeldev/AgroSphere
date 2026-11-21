import type { Metadata } from "next";
import Link from "next/link";
import { CreditCard, Mail, Image as ImageIcon, Map as MapIcon, ShieldCheck, type LucideIcon } from "lucide-react";
import { withSeo } from "@/lib/seo/marketing-meta";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { Eyebrow } from "@/components/marketing/ui";
import { Container } from "@/components/shared/Container";
import { FinalCta } from "@/components/marketing/FinalCta";

export const metadata: Metadata = withSeo("/integrations", {
  title: "Integrations",
  description: "The third-party services AgroSphere uses: Stripe payments, Resend email, Cloudinary images, OpenStreetMap and Cloudflare Turnstile.",
});

// Only services this codebase genuinely uses and that a customer touches. No partner logos, no marketplace claims.
const ITEMS: { icon: LucideIcon; name: string; role: string; body: string }[] = [
  { icon: CreditCard, name: "Stripe", role: "Payments and subscriptions", body: "Card payments from farmers go through Stripe to your own connected Stripe account. Your monthly AgroSphere plan is billed through Stripe too. Stripe's processing fee is passed through at cost, and AgroSphere takes no commission." },
  { icon: Mail, name: "Resend", role: "Transactional email", body: "Order confirmations, invitations, password resets and similar account emails are sent through Resend." },
  { icon: ImageIcon, name: "Cloudinary", role: "Product and store images", body: "Images you upload for products and your storefront are stored and delivered through Cloudinary." },
  { icon: MapIcon, name: "OpenStreetMap", role: "Maps", body: "The nearby-help map on storefronts uses OpenStreetMap map tiles." },
  { icon: ShieldCheck, name: "Cloudflare Turnstile", role: "Spam protection", body: "Public forms such as Contact use Turnstile to keep automated spam out, without asking visitors to solve puzzles." },
];

export default function IntegrationsPage() {
  const demoUrl = tenantStoreUrl("demo");
  return (
    <>
      <div className="pt-28 pb-24 sm:pt-36">
        <Container>
          <nav aria-label="Breadcrumb" className="mx-auto mb-8 max-w-5xl text-sm text-muted-foreground">
            <ol className="flex items-center gap-2">
              <li><Link href="/" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Home</Link></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-foreground">Integrations</li>
            </ol>
          </nav>
          <div className="mx-auto max-w-3xl mk-rise mk-rise-1 text-center">
            <Eyebrow>Integrations</Eyebrow>
            <h1 className="font-display mt-4 text-4xl font-semibold leading-[1.02] tracking-[-0.035em] text-balance text-foreground sm:text-7xl">Built on services you can verify</h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-xl">
              These are the third-party services AgroSphere actually uses today. There is no public API or app marketplace yet.
            </p>
          </div>
          <ul className="mx-auto mt-16 grid max-w-5xl grid-cols-1 gap-6 md:grid-cols-2">
            {ITEMS.map((it) => (
              <li key={it.name} className="flex flex-col gap-3 rounded-2xl bg-card p-6 ring-1 ring-foreground/10 sm:p-8">
                <it.icon className="size-6 text-primary-ink" aria-hidden="true" />
                <h2 className="font-display text-2xl font-semibold tracking-[-0.01em] text-foreground">{it.name}</h2>
                <p className="text-sm font-medium text-primary-ink">{it.role}</p>
                <p className="text-base leading-relaxed text-muted-foreground">{it.body}</p>
              </li>
            ))}
          </ul>
          <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-muted-foreground">
            See how we handle data on the <Link href="/security" className="font-medium text-primary-ink underline-offset-4 hover:underline">Security &amp; Trust</Link> page, or <Link href="/contact" className="font-medium text-primary-ink underline-offset-4 hover:underline">ask us</Link> about something specific.
          </p>
        </Container>
      </div>
      <FinalCta demoUrl={demoUrl} />
    </>
  );
}
