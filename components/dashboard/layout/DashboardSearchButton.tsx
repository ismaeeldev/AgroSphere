"use client";

import { useMemo } from "react";
import { Search } from "lucide-react";
import { CommandPalette, type CommandPaletteItem } from "@/components/shared/CommandPalette";
import { Kbd } from "@/components/ui/kbd";
import { groupNavSections } from "./nav-icons";
import type { NavSection } from "@/lib/dashboard-nav";

// Search button + Ctrl K palette. `sections` is already role/plan filtered server-side by
// getVisibleNavSections, so the palette can never offer a page the role cannot open.
export function DashboardSearchButton({ sections }: { sections: NavSection[] }) {
  const items = useMemo<CommandPaletteItem[]>(() => {
    const out: CommandPaletteItem[] = groupNavSections(sections).flatMap((g) =>
      g.items.map((s) => ({ label: s.label, href: s.href, group: g.label })),
    );
    out.push({ label: "Account", href: "/dashboard/account", group: "Workspace", keywords: ["profile", "mfa", "password"] });
    return out;
  }, [sections]);

  return (
    <CommandPalette
      items={items}
      placeholder="Search pages..."
      trigger={
        <>
          <span className="flex items-center gap-2">
            <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="max-sm:sr-only">Search</span>
          </span>
          <Kbd className="hidden border-0 bg-foreground/[0.06] sm:inline-flex">Ctrl K</Kbd>
        </>
      }
      className="h-9 gap-2 rounded-lg border-0 bg-foreground/[0.04] px-3 text-[13px] text-muted-foreground ring-1 ring-foreground/10 hover:bg-foreground/[0.07] hover:text-foreground sm:w-64 sm:justify-between max-md:size-11 max-md:justify-center max-md:bg-transparent max-md:px-0 max-md:ring-0"
    />
  );
}
