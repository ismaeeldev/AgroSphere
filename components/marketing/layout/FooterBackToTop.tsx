"use client";

import { ArrowUp } from "lucide-react";

// Always rendered inside the footer (static, never fixed/conditional), so it cannot shift layout. Smooth unless the user prefers reduced motion;
// afterwards focus moves to <main> so keyboard users land at the top of the page, not on a now-offscreen button.
export function FooterBackToTop() {
  return (
    <button
      type="button"
      onClick={() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        document.getElementById("main-content")?.focus({ preventScroll: true });
      }}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-4 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
    >
      Back to top
      <ArrowUp className="size-3.5" aria-hidden="true" />
    </button>
  );
}
