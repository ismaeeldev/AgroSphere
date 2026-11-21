"use client";

import { RouteErrorFallback, type FallbackError } from "@/components/shared/RouteErrorFallback";

// Module 14.2 - Super Admin route-level error boundary (light-only palette comes from the platform layout's tokens).
export default function PlatformError({ error, reset }: { error: FallbackError; reset: () => void }) {
  return <RouteErrorFallback error={error} reset={reset} scope="platform" homeHref="/super-admin" homeLabel="Back to overview" title="Something went wrong" description="This page failed to load and the error was reported. Retry, or return to the overview." />;
}
