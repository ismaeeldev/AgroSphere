import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { cn } from "@/lib/utils";

// Module 7.1 — the Storefront's own 404, rendered INSIDE the tenant chrome (navbar/footer stay, so
// a farmer who mistyped a link can keep shopping). Reached via app/(storefront)/[...notFound] for
// unmatched paths and via notFound() from any storefront page. Before this existed an unknown
// path on a tenant subdomain fell through to Next's bare default 404 with the PLATFORM title
// ("AgroSphere | Smart Crop Protection") and no way back into the store (Pass IV item 16).
//
// The layout's title template turns this into "Page not found | {Tenant name}".
export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

// Plain class strings, not buttonVariants(): components/ui/button.tsx is a "use client" module, and
// calling its cva function from this Server Component throws at render time (found live: the 404
// crashed into error.tsx). Mirrors the default/outline button look.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BUTTON = "inline-flex h-11 items-center justify-center rounded-lg px-6 text-sm font-medium whitespace-nowrap transition-colors";

export default function StorefrontNotFound() {
  return (
    <section className="flex min-h-[78vh] items-center justify-center bg-background px-4 pb-24 pt-32">
      <div className="w-full max-w-xl space-y-6 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
          <SearchX className="size-7" aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary-ink">Error 404</p>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">We couldn&apos;t find that page</h1>
        <p className="mx-auto max-w-md text-muted-foreground">
          The link may be old or mistyped. Search the store, or head back and keep browsing.
        </p>
        <form action="/products" method="get" role="search" className="mx-auto flex w-full max-w-md items-center gap-2">
          <input type="search" name="q" aria-label="Search products" placeholder="Search products, e.g. insecticide" className={cn("h-11 min-w-0 flex-1 rounded-full border bg-card px-5 text-sm placeholder:text-muted-foreground", FOCUS_RING)} />
          <button type="submit" className={cn(BUTTON, "h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90", FOCUS_RING)}>Search</button>
        </form>
        <div className="flex flex-col items-stretch justify-center gap-3 pt-2 sm:flex-row sm:items-center">
          <Link href="/" className={cn(BUTTON, "h-11 rounded-full bg-primary px-8 font-semibold text-primary-foreground hover:bg-primary/90", FOCUS_RING)}>
            Back to store
          </Link>
          <Link href="/products" className={cn(BUTTON, "h-11 rounded-full border bg-card px-8 font-semibold text-foreground hover:bg-muted", FOCUS_RING)}>
            Browse all products
          </Link>
        </div>
      </div>
    </section>
  );
}
