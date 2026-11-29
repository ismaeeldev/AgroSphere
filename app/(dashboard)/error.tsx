"use client";

import { RouteErrorFallback, type FallbackError } from "@/components/shared/RouteErrorFallback";

// Module 14.2 - Company Dashboard route-level error boundary (sidebar/topbar stay mounted).
export default function DashboardError({ error, reset }: { error: FallbackError; reset: () => void }) {
  return <RouteErrorFallback error={error} reset={reset} scope="dashboard" homeHref="/dashboard" homeLabel="Back to dashboard" />;
}
