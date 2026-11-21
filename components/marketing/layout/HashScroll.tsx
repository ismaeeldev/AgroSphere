"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Deep links like /privacy#11-cookies did not scroll on a fresh load (the target sat thousands of px down). Once the page has
// hydrated and settled, bring the hash target into view and move focus there; reduced motion gets an instant jump.
export function HashScroll() {
  const pathname = usePathname();
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 350);
    return () => window.clearTimeout(t);
  }, [pathname]);
  return null;
}
