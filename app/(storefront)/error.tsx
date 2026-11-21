"use client";

import { RouteErrorFallback, type FallbackError } from "@/components/shared/RouteErrorFallback";

// Module 7.1 / 14.2 - Storefront route-level error boundary, tenant-themed (primary = tenant colour).
// Next renders error.tsx INSIDE the segment layout so the navbar stays; the layout's own tenant/theme
// reads are written never to throw (app/global-error.tsx is the last resort for root-layout failures).
export default function StorefrontError({ error, reset }: { error: FallbackError; reset: () => void }) {
  return (
    <RouteErrorFallback
      error={error}
      reset={reset}
      scope="storefront"
      homeHref="/"
      homeLabel="Back to store home"
      title="This page didn't load"
      description="Something went wrong on our side. Try again — if it keeps happening, come back in a few minutes."
      primaryClassName="text-primary-foreground bg-[color:var(--primary)] hover:bg-[color:var(--primary)]/90"
    />
  );
}
