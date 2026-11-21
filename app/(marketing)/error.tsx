"use client";

import { RouteErrorFallback, type FallbackError } from "@/components/shared/RouteErrorFallback";

// Module 14.2 - Marketing route-level error boundary (renders inside the marketing layout, so the nav stays).
// The wrapper clears the fixed navbar and gives the fallback card the same atmosphere as the rest of the site.
export default function MarketingError({ error, reset }: { error: FallbackError; reset: () => void }) {
  return (
    <div className="mk-rise mk-rise-1 pb-24 pt-32 [&>div]:py-0">
      <RouteErrorFallback error={error} reset={reset} scope="marketing" homeHref="/" homeLabel="Back to home" />
    </div>
  );
}
