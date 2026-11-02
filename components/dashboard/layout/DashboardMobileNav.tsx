"use client";

import Link from "next/link";
import { Menu } from "lucide-react";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { NavSection } from "@/lib/dashboard-nav";
import { NAV_ICONS, isNavSectionActive } from "./nav-icons";

// Icons come from the shared client-side NAV_ICONS map (nav-icons.ts) — component references
// can't cross the Server->Client boundary as props (an earlier version passing them from the
// server DashboardTopbar threw "Functions cannot be passed directly to Client Components").
// Active state uses usePathname(), not a server-provided pathname prop: the topbar that renders
// this lives in the persistent (dashboard) layout, so a server value goes stale on client-side
// navigation (6.1 final audit).

// Module 6.1 UI audit fix — the spec's "overlay drawer below `md:`" requirement had no actual
// implementation: DashboardSidebar was `hidden ... md:flex`, so below md: there was NO sidebar
// AND no way to open one (a real navigation dead-end on mobile, confirmed at 390px during the
// live Playwright audit). This client component owns the trigger (rendered in the topbar) and
// the drawer itself, kept separate from the server-rendered DashboardSidebar so the icon-collapse
// desktop/tablet rendering stays a server component with no client JS cost.
//
// Deliberately overrides Sheet's default slide-in transition with a plain opacity fade — this
// project's motion-restraint rule for the Dashboard/Super Admin register explicitly forbids
// slide/spring effects (that's reserved for the separate, more theatrical Marketing Site), even
// though Sheet's shared primitive defaults to a slide for its more general-purpose use elsewhere.
export function DashboardMobileNav({
  sections,
  brandName = "AgroSphere",
}: {
  sections: NavSection[];
  brandName?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? "";

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="Open navigation menu"
          />
        }
      >
        <Menu className="size-5" />
      </SheetTrigger>
      <SheetContent
        side="left"
        // `!` overrides collide with Sheet's own slide-in/slide-out utility classes (Tailwind
        // applies declaration order, not specificity, for same-layer utilities, so a later
        // same-specificity class wins — `!animate-none` plus explicit opacity keyframe classes is
        // the reliable way to fully replace, not blend with, the inherited slide transform).
        className="w-64 max-w-[85vw] gap-0 p-0 !animate-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 duration-150"
      >
        <SheetHeader className="h-16 shrink-0 justify-center border-b px-4">
          <SheetTitle className="truncate text-sm font-bold tracking-tight">{brandName}</SheetTitle>
          <SheetDescription className="sr-only">Dashboard navigation</SheetDescription>
        </SheetHeader>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-2">
          {sections.map((section) => {
            const isActive = isNavSectionActive(section.href, pathname);
            const Icon = NAV_ICONS[section.key];
            return (
              <Link
                key={section.key}
                href={section.href}
                onClick={() => setOpen(false)}
                aria-current={isActive ? "page" : undefined}
                className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary/10 font-semibold text-primary"
                      : "text-foreground/80 hover:bg-muted hover:text-foreground"
                  )}
                >
                  {Icon && <Icon className="size-4 shrink-0" />}
                  <span className="truncate">{section.label}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
