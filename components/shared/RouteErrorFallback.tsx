"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { reportError } from "@/lib/error-reporting";

// Module 14.2 - the shared scoped fallback used by every route-group error.tsx (Marketing,
// Super Admin, Dashboard, Storefront). Next renders error.tsx INSIDE the segment's layout, so the
// nav/sidebar chrome stays mounted. No raw error text is ever shown: only a short "Reference"
// (the Next digest, or an x-request-id passed in) the user can copy for support.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Storefront and marketing pages sit under a FIXED navbar (every page there starts with ~7rem of top padding); an error card centred with only py-12 slid under it.
const FIXED_NAV_SCOPES: RouteErrorFallbackProps["scope"][] = ["storefront", "marketing"];

export type FallbackError = Error & { digest?: string };

export interface RouteErrorFallbackProps {
  error: FallbackError;
  reset: () => void;
  scope: "marketing" | "platform" | "dashboard" | "storefront";
  homeHref: string;
  homeLabel: string;
  title?: string;
  description?: string;
  /** Extra classes for the primary button (Storefront passes its tenant-themed background). */
  primaryClassName?: string;
}

/** The only user-visible diagnostic: digest (server-render errors) or nothing. */
export function errorReference(error: { digest?: string } | null | undefined): string | undefined {
  const d = error?.digest;
  return typeof d === "string" && d.length > 0 ? d : undefined;
}

export function RouteErrorFallback(p: RouteErrorFallbackProps) {
  const [copied, setCopied] = useState(false);
  const ref = errorReference(p.error);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const [retrying, startRetry] = useTransition();

  // reset() alone only re-renders the client boundary: after an error thrown while the page rendered ON THE SERVER it just shows the same error again
  // (the failed result is what Next still holds). The retry therefore asks the server for the page again, then resets the boundary, and shows progress.
  function retry() {
    startRetry(() => {
      router.refresh();
      p.reset();
    });
  }

  // The failed page's focused element is gone: move keyboard/screen-reader focus to the message so it is not left on <body>.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    // Client boundary report; deduped by digest against the server wrapper (reportError()).
    const w = typeof window !== "undefined" ? window.location : undefined;
    const host = w?.hostname ?? "";
    reportError(p.error, {
      source: "client",
      route: w?.pathname,
      digest: ref,
      tenantId: p.scope === "storefront" || p.scope === "dashboard" ? host.split(".")[0] || null : null,
    });
  }, [p.error, p.scope, ref]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(ref ?? "");
      setCopied(true);
    } catch {
      /* clipboard unavailable: the reference stays selectable */
    }
  }

  return (
    <section role="alert" aria-live="assertive" data-error-scope={p.scope} className={cn("flex items-center justify-center px-4", FIXED_NAV_SCOPES.includes(p.scope) ? "min-h-[70vh] pb-20 pt-32" : "min-h-[40vh] py-12")}>
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6 text-center text-card-foreground">
        <AlertTriangle className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
        <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight text-foreground outline-none [overflow-wrap:anywhere]">{p.title ?? "Something went wrong loading this page"}</h1>
        <p className="text-sm text-muted-foreground">
          {p.description ?? "This has been reported. Try again — if it keeps happening, come back in a few minutes."}
        </p>
        <div className="flex flex-col items-stretch justify-center gap-2 pt-1 sm:flex-row sm:items-center">
          <Button onClick={retry} disabled={retrying} aria-busy={retrying} className={cn("min-h-9 gap-2 max-md:min-h-11 px-4 motion-reduce:transition-none", FOCUS_RING, p.primaryClassName)}>
            {retrying && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {retrying ? "Trying again..." : "Try again"}
          </Button>
          <Link href={p.homeHref} className={cn(buttonVariants({ variant: "outline" }), "min-h-9 max-md:min-h-11 px-4 motion-reduce:transition-none", FOCUS_RING)}>
            {p.homeLabel}
          </Link>
        </div>
        {ref && (
          <p className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
            <span>
              Reference: <code className="select-all font-mono text-xs [overflow-wrap:anywhere]">{ref}</code>
            </span>
            <button
              type="button"
              onClick={copy}
              aria-label={copied ? "Error reference copied" : "Copy error reference"}
              aria-live="polite"
              className={cn("inline-flex min-h-8 min-w-8 max-md:min-h-11 max-md:min-w-11 items-center justify-center rounded-md px-2 underline motion-reduce:transition-none", FOCUS_RING)}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
