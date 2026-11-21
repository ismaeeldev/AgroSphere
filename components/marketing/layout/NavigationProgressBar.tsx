"use client";

import { useEffect, useState, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Top-loading progress bar for page navigation feedback, matching the Linear / Vercel style:
// a slim (h-0.5), auto-advancing, gradient bar at the very top of the viewport (z-[100]),
// themed to AgroSphere's secondary/primary green accent, which appears immediately upon
// navigation click, advances smoothly, and completes with a fade-out once the route updates.
// Respects prefers-reduced-motion via the global CSS guard and conditional transition styling.
export function NavigationProgressBar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const loadingRef = useRef(false);
  const progressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const finishTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Complete the bar asynchronously whenever pathname or searchParams change
  useEffect(() => {
    if (!loadingRef.current) return;

    if (progressTimerRef.current) clearInterval(progressTimerRef.current);

    const completeTimer = setTimeout(() => {
      setProgress(100);
      finishTimerRef.current = setTimeout(() => {
        setVisible(false);
        setLoading(false);
        loadingRef.current = false;
        setProgress(0);
      }, 250);
    }, 0);

    return () => {
      clearTimeout(completeTimer);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    };
  }, [pathname, searchParams]);

  // Intercept in-app link clicks to trigger the progress bar immediately
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement)?.closest("a");
      if (!target || !target.href) return;

      // Only handle internal navigation links with same origin, no download, no target="_blank"
      const href = target.getAttribute("href");
      if (
        !href ||
        href.startsWith("#") ||
        href.startsWith("mailto:") ||
        href.startsWith("tel:") ||
        target.target === "_blank" ||
        target.hasAttribute("download") ||
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey
      ) {
        return;
      }

      try {
        const nextUrl = new URL(target.href, window.location.href);
        const currentUrl = new URL(window.location.href);

        // If target is external or same URL + search, ignore
        if (nextUrl.origin !== currentUrl.origin) return;
        if (
          nextUrl.pathname === currentUrl.pathname &&
          nextUrl.search === currentUrl.search
        ) {
          return;
        }

        // Start loading bar
        if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
        if (progressTimerRef.current) clearInterval(progressTimerRef.current);

        loadingRef.current = true;
        setVisible(true);
        setLoading(true);
        setProgress(15);

        // Auto-advance with realistic deceleration curve (15% -> 40% -> 65% -> 85%)
        progressTimerRef.current = setInterval(() => {
          setProgress((prev) => {
            if (prev >= 88) {
              if (progressTimerRef.current) clearInterval(progressTimerRef.current);
              return prev;
            }
            const increment = Math.max(1, (90 - prev) * 0.15);
            return prev + increment;
          });
        }, 120);
      } catch {
        // Safe no-op on invalid URL
      }
    };

    document.addEventListener("click", handleDocumentClick, true);
    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      if (progressTimerRef.current) clearInterval(progressTimerRef.current);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 right-0 z-[100] h-0.5 overflow-hidden bg-transparent"
    >
      <div
        className="h-full origin-left w-full bg-gradient-to-r from-secondary via-secondary to-secondary duration-200 ease-out shadow-[0_0_8px_rgba(76,175,80,0.6)]"
        style={{
          transform: `scaleX(${progress / 100})`,
          opacity: progress === 100 || !loading ? 0 : 1,
          transitionProperty: "transform, opacity",
          transitionDuration: progress === 100 ? "250ms" : "200ms",
        }}
      />
    </div>
  );
}
