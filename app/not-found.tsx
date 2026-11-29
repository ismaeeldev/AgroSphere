import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowRight } from "lucide-react";
import { classifyHost } from "@/lib/seo/robots-sitemap";
import { tenantStoreUrl } from "@/lib/tenant-host";
import { MarketingNavbar } from "@/components/marketing/layout/MarketingNavbar";
import { MarketingFooter } from "@/components/marketing/layout/MarketingFooter";
import { SkipLink } from "@/components/shared/SkipLink";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

const SUGGESTIONS = [
  { href: "/features", label: "Features", hint: "What the platform does" },
  { href: "/pricing", label: "Pricing", hint: "Plans, month to month" },
  { href: "/faq", label: "FAQ", hint: "Straight answers" },
  { href: "/get-started", label: "Get started", hint: "Apply for your storefront" },
];

// Module 15.3: root fallback 404. Host-aware: on the marketing host it is a full marketing page (navbar, helpful links, footer);
// on tenant and platform hosts it stays neutral (no marketing links that would 404 there, no tenant data, no route detail).
export default async function NotFound() {
  const h = await headers();
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const kind = classifyHost(h.get("host") ?? root, root, process.env.PLATFORM_HOST ?? `admin.${root}`);

  if (kind === "marketing") {
    return (
      <>
        <SkipLink />
        <MarketingNavbar demoUrl={tenantStoreUrl("demo")} />
        <main id="main-content" tabIndex={-1} className="relative isolate overflow-hidden outline-none">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
            <div className="mk-blob absolute -right-24 -top-32 size-[480px] rounded-full bg-secondary/15 blur-[110px]" />
            <div className="mk-blob mk-blob-b absolute -left-32 top-48 size-[380px] rounded-full bg-accent/10 blur-[100px]" />
          </div>
          <div className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-6 pb-20 pt-36 text-center">
            <p className="font-display text-[8rem] font-semibold leading-none tracking-[-0.05em] text-foreground/10 sm:text-[12rem]" aria-hidden="true">404</p>
            <h1 className="-mt-6 max-w-2xl text-balance font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-foreground sm:-mt-10 sm:text-5xl">This page has gone off the field</h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-muted-foreground">The address may be mistyped or the page may have moved. Here is where most people were headed.</p>
            <ul className="mt-10 grid w-full gap-3 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <li key={s.href}>
                  <Link href={s.href} className="group flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-card px-5 py-3 text-left ring-1 ring-foreground/10 transition-all duration-300 hover:-translate-y-0.5 hover:ring-secondary/50 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                    <span><span className="block text-sm font-semibold text-foreground">{s.label}</span><span className="block text-xs text-muted-foreground">{s.hint}</span></span>
                    <ArrowRight className="size-4 text-primary-ink transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/" className="mt-8 inline-flex min-h-11 items-center rounded-full bg-primary px-7 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">Go to the home page</Link>
          </div>
        </main>
        <MarketingFooter />
      </>
    );
  }

  return (
    <main className="relative flex min-h-screen flex-col items-start justify-center gap-4 overflow-hidden bg-background px-6 sm:mx-auto sm:max-w-3xl sm:px-8">
      <p className="relative font-mono text-xs font-semibold uppercase tracking-[0.16em] text-primary-ink">Error 404</p>
      <p aria-hidden className="relative font-heading text-8xl font-semibold leading-none tracking-tight text-foreground/10 sm:text-[10rem]">404</p>
      <h1 className="relative font-heading text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Page not found</h1>
      <p className="relative max-w-md text-base text-muted-foreground">The page you are looking for does not exist or has moved.</p>
      <div className="relative mt-4 flex flex-wrap items-center justify-start gap-3">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Go to the home page
        </Link>
        <Link href="/contact" className="inline-flex min-h-11 items-center rounded-md border border-border bg-background px-6 text-sm font-medium text-foreground transition-colors hover:bg-muted motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Contact us
        </Link>
      </div>
    </main>
  );
}
