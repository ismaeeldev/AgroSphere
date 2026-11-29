"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

// Must render INSIDE a <Link>. Shows a small spinner while that link's navigation is pending (slow network, uncached page), and exposes
// data-pending so the link can dim / lock itself with `has-[[data-pending=true]]:`. Nothing renders (and no space is taken, unless
// `reserve`) when idle, so it never shifts the label.
export function LinkPending({ className = "h-4 w-4", reserve = false }: { className?: string; reserve?: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <span data-pending={pending} className={pending || reserve ? "inline-flex" : "hidden"} role={pending ? "status" : undefined} aria-live="polite">
      {pending ? (
        <>
          <Loader2 className={`${className} animate-spin motion-reduce:animate-none`} aria-hidden="true" />
          <span className="sr-only">Opening</span>
        </>
      ) : null}
    </span>
  );
}
