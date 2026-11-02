"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/dashboard/settings/branding", label: "Brand & Theme" },
  { href: "/dashboard/settings/content", label: "Page Content" },
  { href: "/dashboard/settings/pages", label: "Page Visibility" },
  { href: "/dashboard/settings/seo", label: "SEO" },
];

// Module 9.7: owner/admin only. Absent (not disabled) for every other role.
const APPEARANCE_TAB = { href: "/dashboard/settings/appearance", label: "Dashboard Appearance" };

// Module 9.6 - sub-navigation shared by the four Storefront CMS pages (rendered by each page, not by a
// settings layout, so it never wraps the sibling Support settings page).
export function SettingsTabs({ showAppearance = false }: { showAppearance?: boolean }) {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Settings sections" className="-mx-1 flex gap-1 overflow-x-auto border-b px-1 pb-px scrollbar-hide">
      {(showAppearance ? [...TABS, APPEARANCE_TAB] : TABS).map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              active ? "border-secondary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
