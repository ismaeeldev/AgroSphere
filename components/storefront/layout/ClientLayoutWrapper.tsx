"use client";

import { useEffect, type CSSProperties, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SkipLink } from "@/components/shared/SkipLink";
import { BackToTop } from "@/components/shared/BackToTop";
import { ServiceWorkerRegister } from "./PwaClient";

const POPSTATE_REMOUNT_WINDOW_MS = 2000;
let lastPopStateAt = 0;
let activeRefresh: (() => void) | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    lastPopStateAt = Date.now();
    activeRefresh?.();
  });
}

// Module 7.1 — the navbar/footer are now passed in as already-built elements by the server
// layout (app/(storefront)/layout.tsx), which owns the tenant/theme/session/cart reads. This
// wrapper keeps ONLY its original job: hiding the chrome on the full-page routes. `style` carries
// the --tenant-* CSS custom properties, set on this root so every descendant (chrome, page
// content AND the `floating` ChatbotFAB) can reference them.
export function ClientLayoutWrapper({
  children,
  navbar,
  footer,
  floating,
  banner,
  announcement,
  style,
}: {
  children: ReactNode;
  navbar: ReactNode;
  footer: ReactNode;
  floating?: ReactNode;
  /** Module 7.5 — the email-verification banner (top of <main>, below the navbar). */
  banner?: ReactNode;
  /** SF-C: the already-built announcement / closed bar (constant 2.25rem), or null. */
  announcement?: ReactNode;
  style?: CSSProperties;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isFullPage = pathname === "/login" || pathname === "/signup" || pathname === "/chatbot" || pathname === "/forgot-password" || pathname === "/reset-password" || pathname.startsWith("/verify-email/confirm");
  // The verify-email landing page is where the banner's job gets done — never nag on it.
  const showBanner = !isFullPage && !pathname.startsWith("/verify-email");

  // Back/Forward is served from the client router cache with NO server round-trip, so a page
  // rendered while the tenant was active (branded chrome, session state) would resurface after
  // the store is suspended / soft-deleted, or after logout. Re-validating the restored entry
  // against the server lets the layout's access check swap in the block page (Pass III item 11).
  // The cached render still paints instantly; this only corrects it if the server disagrees.
  //
  // The listener lives at MODULE level, not in this component: when the previous entry rendered
  // outside this layout (e.g. the /tenant-suspended block page), Back REMOUNTS this wrapper only
  // after popstate has already fired — a component-scoped listener never saw it (found live).
  useEffect(() => {
    const refresh = () => setTimeout(() => router.refresh(), 0);
    activeRefresh = refresh;
    if (Date.now() - lastPopStateAt < POPSTATE_REMOUNT_WINDOW_MS) refresh();
    return () => {
      if (activeRefresh === refresh) activeRefresh = null;
    };
  }, [router]);

  return (
    <div data-storefront className="min-h-svh flex flex-col bg-background text-foreground" style={announcement && !isFullPage ? { ...style, ['--sf-bar-h' as string]: '2.25rem', paddingTop: '2.25rem' } : style}>
      <SkipLink />
      <ServiceWorkerRegister />
      {!isFullPage && announcement}
      {!isFullPage && navbar}
      <main id="main-content" tabIndex={-1} className={`flex-1 outline-none${!isFullPage && floating ? " max-md:pb-[calc(4rem+env(safe-area-inset-bottom,0px))]" : ""}`}>
        {showBanner && banner}
        {children}
      </main>
      {!isFullPage && footer}
      {!isFullPage && floating}
      {!isFullPage && <BackToTop />}
    </div>
  );
}
