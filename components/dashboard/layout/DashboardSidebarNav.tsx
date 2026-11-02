"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavSection } from "@/lib/dashboard-nav";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { NAV_ICONS, isNavSectionActive } from "./nav-icons";

// Client half of DashboardSidebar — owns only the active-state highlight (usePathname, so it
// tracks client-side navigation; see nav-icons.ts). Section FILTERING still happens server-side
// in DashboardSidebar via getVisibleNavSections(); this component renders exactly what it's given.
export function DashboardSidebarNav({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname() ?? "";

  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-2 lg:p-3">
      {sections.map((section) => {
        const isActive = isNavSectionActive(section.href, pathname);
        const Icon = NAV_ICONS[section.key];
        // Between `md:` and `lg:` the sidebar is icon-only, so every item gets a tooltip. Do NOT
        // put `lg:hidden` on the TooltipTrigger — the Link is its child, so that hides the whole
        // nav item at lg+ (a real bug caught in 6.1's first live audit). Only TooltipContent is
        // lg:hidden.
        return (
          <Tooltip key={section.key}>
            <TooltipTrigger
              render={
                <Link
                  href={section.href}
                  aria-current={isActive ? "page" : undefined}
                  aria-label={section.label}
                  className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              }
            >
              <span
                className={cn(
                  "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-primary/10 font-semibold text-primary"
                    : "text-foreground/80 hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="hidden truncate lg:inline">{section.label}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" className="lg:hidden">
              {section.label}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
