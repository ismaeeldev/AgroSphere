"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Module 7.1 — the Storefront's route-level error boundary. Catches an error thrown while
// rendering a storefront PAGE (server or client) and renders it inside the still-working tenant
// chrome, so the farmer keeps the navbar and can retry or leave. Before this existed a throwing
// storefront page fell through to Next's unbranded default error screen (Pass IV item 16).
//
// It deliberately cannot catch an error thrown by app/(storefront)/layout.tsx itself (Next renders
// a segment's error.tsx INSIDE that segment's layout) — the layout's tenant/theme/session reads
// are written to never throw for that reason (each falls back to neutral defaults).
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export default function StorefrontError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // TODO: Sentry.captureException(error) once Module 14.3 wires the Sentry wizard
    console.error(error);
  }, [error]);

  return (
    <section role="alert" className="min-h-[70vh] flex items-center justify-center px-4 pt-28 pb-20">
      <div className="page-rise max-w-md w-full text-center space-y-5">
        <AlertTriangle className="h-12 w-12 mx-auto text-muted-foreground" aria-hidden="true" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">This page didn&apos;t load</h1>
        <p className="text-muted-foreground">
          Something went wrong on our side. Try again — if it keeps happening, come back in a few minutes.
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
          <Button
            onClick={reset}
            className={cn("h-11 px-6 text-primary-foreground bg-[color:var(--primary)] hover:bg-[color:var(--primary)]/90", FOCUS_RING)}
          >
            Try again
          </Button>
          <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-6", FOCUS_RING)}>
            Back to store home
          </Link>
        </div>
        {error.digest && <p className="text-xs text-muted-foreground">Reference: {error.digest}</p>}
      </div>
    </section>
  );
}
