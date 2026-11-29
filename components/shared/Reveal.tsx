"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Storefront reveal (SF-C): the same CSS-first, once-only, no-JS-safe pattern as the marketing site (.mk-reveal in globals.css), WITHOUT
// framer-motion, so home/footer hydration does not pay for the animation library. Server HTML is fully visible; after hydration only
// elements still below the fold are marked data-reveal="pending" (fade + 14px rise) and flipped to "in" by ONE shared IntersectionObserver.
// Already-visible / scrolled-past elements are never hidden (no flash), nothing replays, reduced motion never marks anything.
let io: IntersectionObserver | null = null;
function watch(el: HTMLElement): (() => void) | void {
  if (el.dataset.reveal === "in") return;
  if (typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  if (el.dataset.reveal !== "pending" && (r.top < window.innerHeight * 0.92 || r.bottom <= 0)) return;
  io ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        (e.target as HTMLElement).dataset.reveal = "in";
        io?.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.01 }
  );
  el.dataset.reveal = "pending";
  io.observe(el);
  return () => io?.unobserve(el);
}

function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) return watch(el) ?? undefined;
  }, []);
  return ref;
}

/** Fade + 14px rise once when scrolled into view. `delay` is in seconds (rounded to 60 ms steps, max 0.36 s). */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("mk-reveal", className)} data-delay={delay > 0 ? Math.max(1, Math.min(6, Math.round(delay / 0.06))) : undefined}>
      {children}
    </div>
  );
}

/** Parent whose direct <StaggerItem> children rise in one after another (60 ms steps, capped). */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("mk-stagger", className)}>
      {children}
    </div>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mk-stagger-item", className)}>{children}</div>;
}
