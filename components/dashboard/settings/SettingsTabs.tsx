"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const BASE_TABS = [
  { href: "/dashboard/settings/branding", label: "Brand & Theme" },
  { href: "/dashboard/settings/content", label: "Page Content" },
  { href: "/dashboard/settings/pages", label: "Page Visibility" },
  { href: "/dashboard/settings/seo", label: "SEO" },
];

// Owner/admin only (the support contact, timezone and policies routes are guarded the same way).
const STORE_TAB = { href: "/dashboard/settings/support", label: "Store and support" };

// Module 9.7: owner/admin only. Absent (not disabled) for every other role.
const APPEARANCE_TAB = { href: "/dashboard/settings/appearance", label: "Dashboard Appearance" };

// Module 9.6 - sub-navigation shared by the four Storefront CMS pages (rendered by each page, not by a
// settings layout, so it never wraps the sibling Support settings page).
export function SettingsTabs({ showAppearance = false, showStore = false }: { showAppearance?: boolean; showStore?: boolean }) {
  const pathname = usePathname() ?? "";
  const navRef = useRef<HTMLElement>(null);
  // On narrow screens the tab strip scrolls: bring the current tab into view so it is never hidden off-screen.
  useEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && el && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = el.offsetLeft - 12;
  }, [pathname]);
  const tabs = [...(showStore ? [STORE_TAB] : []), ...BASE_TABS, ...(showAppearance ? [APPEARANCE_TAB] : [])];
  return (
    <nav ref={navRef} aria-label="Settings sections" className="flex max-w-full gap-1.5 overflow-x-auto rounded-xl border border-border/80 bg-muted/40 p-1.5 shadow-2xs backdrop-blur-xs scrollbar-hide sm:w-fit">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95 sm:min-h-8.5 motion-reduce:transition-none motion-reduce:transform-none",
              active ? "bg-background text-foreground shadow-2xs ring-1 ring-border/80" : "text-muted-foreground hover:bg-card/70 hover:text-foreground"
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
