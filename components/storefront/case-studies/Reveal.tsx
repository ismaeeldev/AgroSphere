"use client";

import { useEffect, useRef, type ReactNode } from "react";

// Scroll reveal for content that starts below the fold. Content is fully visible by default (no JS, print, reduced motion, or already on
// screen): only a block that is still below the viewport after hydration is tucked away (via class toggles, never an inline style attribute,
// which the CSP blocks) and eased in as it scrolls into view, so nothing flashes and nothing can stay hidden.
const HIDDEN = ["opacity-0", "translate-y-4"];

export function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    el.classList.add(...HIDDEN);
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          // next frame so the browser has painted the hidden state and the change is animated
          requestAnimationFrame(() => el.classList.remove(...HIDDEN));
          io.disconnect();
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      el.classList.remove(...HIDDEN);
    };
  }, []);
  return (
    <div ref={ref} className={`transition-[opacity,translate] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`}>
      {children}
    </div>
  );
}
