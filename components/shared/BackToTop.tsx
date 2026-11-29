"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

// SF3: "back to top" for long storefront pages. Bottom-LEFT so it never collides with the chat button (bottom-right) or sticky bars' CTAs.
export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 900);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      className="fixed bottom-5 start-4 z-40 inline-flex size-11 items-center justify-center rounded-full border bg-card text-foreground shadow-lg outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
    >
      <ArrowUp className="size-5" aria-hidden="true" />
    </button>
  );
}
