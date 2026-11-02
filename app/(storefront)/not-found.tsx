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
    <section className="min-h-[70vh] flex items-center justify-center px-4 pt-28 pb-20">
      <div className="page-rise max-w-md w-full text-center space-y-5">
        <SearchX className="h-12 w-12 mx-auto text-muted-foreground" aria-hidden="true" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">We couldn&apos;t find that page</h1>
        <p className="text-muted-foreground">
          The link may be old or mistyped. Head back to the store, or browse everything we stock.
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
          <Link
            href="/"
            className={cn(BUTTON, "text-primary-foreground bg-[color:var(--primary)] hover:bg-[color:var(--primary)]/90", FOCUS_RING)}
          >
            Back to store home
          </Link>
          <Link href="/products" className={cn(BUTTON, "border border-border bg-background text-foreground hover:bg-muted", FOCUS_RING)}>
            Browse products
          </Link>
        </div>
      </div>
    </section>
  );
}
