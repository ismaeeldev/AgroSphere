"use client";

import { Search } from "lucide-react";
import { CommandPalette, type CommandPaletteItem } from "@/components/shared/CommandPalette";
import { Kbd } from "@/components/ui/kbd";
import { PLATFORM_NAV_ITEMS, PLATFORM_SETTINGS_CHILDREN } from "./platform-nav";

// Search trigger (button labelled "Search" + Ctrl K hint) backed by the shared CommandPalette, listing platform pages.
const ITEMS: CommandPaletteItem[] = [
  ...PLATFORM_NAV_ITEMS.map((i) => ({ label: i.label, href: i.href, group: "Pages" })),
  ...PLATFORM_SETTINGS_CHILDREN.map((c) => ({ label: `Settings: ${c.label}`, href: c.href, group: "Settings" })),
];

export function PlatformSearchButton() {
  return (
    <CommandPalette
      items={ITEMS}
      placeholder="Search platform pages..."
      trigger={
        <>
          <span className="flex items-center gap-2">
            <Search className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="max-sm:sr-only">Search</span>
          </span>
          <Kbd className="hidden border-0 bg-foreground/[0.06] font-mono text-[10px] sm:inline-flex">Ctrl K</Kbd>
        </>
      }
      className="h-11 cursor-pointer gap-2 rounded-lg border-0 bg-foreground/[0.04] lg:h-9 px-3 text-[13px] text-muted-foreground ring-1 ring-foreground/10 transition-colors hover:bg-foreground/[0.07] hover:text-foreground sm:w-64 sm:justify-between max-md:size-11 max-md:justify-center max-md:bg-transparent max-md:px-0 max-md:ring-0"
    />
  );
}
