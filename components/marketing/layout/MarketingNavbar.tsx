"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetClose,
} from "@/components/ui/sheet";
import { useScrolled } from "@/hooks/shared/useScrolled";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

// Per SRS 0.3d: one nav rendered once per interface, via (marketing)/layout.tsx only. Never
// render this component again inside an individual page — Pass II item 10's exact mistake to
// watch for as later Module 4 pages are built.
export function MarketingNavbar() {
  const pathname = usePathname();
  const scrolled = useScrolled(20);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Seamless over hero on home (both "/" and "/marketing-preview")
  const isHome = pathname === "/" || pathname === "/marketing-preview";

  return (
    <header
      className={cn(
        "fixed inset-x-0 z-50 transition-all duration-500 ease-out print:hidden",
        scrolled
          ? "top-3 sm:top-4 px-3 sm:px-6"
          : isHome
          ? "top-0 h-20 bg-transparent border-b border-transparent"
          : "top-0 h-20 bg-background/80 border-b border-border/60 backdrop-blur-md"
      )}
    >
      <div
        className={cn(
          "mx-auto flex items-center justify-between transition-all duration-500 ease-out",
          scrolled
            ? "max-w-5xl h-14 sm:h-15 px-4 sm:px-6 rounded-full border border-foreground/5 dark:border-white/10 bg-[#FAFAF8]/95 dark:bg-card/95 shadow-xl shadow-black/8 backdrop-blur-md"
            : "max-w-7xl h-20 px-4 sm:px-6 lg:px-8"
        )}
      >
        {/* Brand Logo */}
        <Link
          href="/"
          className="group flex items-center gap-2.5 transition-opacity hover:opacity-90"
        >
          <div
            className={cn(
              "flex items-center justify-center rounded-xl bg-gradient-to-br from-[#2E7D32] to-primary shadow-md shadow-primary/20 transition-all duration-300 group-hover:scale-105",
              !scrolled ? "size-10" : "size-8.5 rounded-lg"
            )}
          >
            <svg
              className={cn("text-white transition-all duration-300", !scrolled ? "size-5.5" : "size-4.5")}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>
          <span
            className={cn(
              "font-extrabold tracking-tight text-foreground transition-all duration-300",
              !scrolled ? "text-2xl" : "text-lg sm:text-xl"
            )}
          >
            Agro<span className="text-[#2E7D32]">Sphere</span>
          </span>
        </Link>

        {/* Center Nav Links - Floating Inner Capsule on scroll */}
        <nav
          className={cn(
            "hidden lg:flex items-center transition-all duration-300",
            !scrolled
              ? "gap-8"
              : "rounded-full border border-foreground/5 dark:border-foreground/10 bg-foreground/[0.02] dark:bg-foreground/[0.03] px-5 py-1.5 gap-6"
          )}
        >
          {NAV_LINKS.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "font-medium transition-colors hover:text-foreground",
                  isActive ? "text-[#2E7D32] font-semibold" : "text-foreground/80",
                  !scrolled
                    ? "text-[15px]"
                    : "text-[13.5px]"
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right CTA cluster */}
        <div className="hidden lg:flex items-center gap-4">
          <Link
            href="/contact"
            className={cn(
              "font-medium text-foreground/80 transition-colors hover:text-foreground",
              !scrolled ? "text-[15px] font-semibold mr-2" : "text-[13.5px]"
            )}
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className={cn(
              "group inline-flex items-center gap-1.5 rounded-full bg-[#2E7D32] text-white font-semibold shadow-md shadow-primary/15 transition-all duration-200 hover:bg-[#256628] hover:scale-105 active:scale-95",
              !scrolled ? "h-11 px-6 text-sm" : "h-9.5 px-4.5 text-xs sm:text-[13px]"
            )}
          >
            <span>Get Started</span>
            <svg
              className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
            </svg>
          </Link>
        </div>

        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={sheetOpen ? "Close menu" : "Open menu"}
                className="lg:hidden"
              />
            }
          >
            {/* Hamburger-to-X morph: two bars rotate/translate into an X, the middle bar
                fades out — a plain icon swap (<Menu>/<X>) would instead hard-cut between two
                unrelated icons with no sense of continuity. prefers-reduced-motion is already
                handled globally (app/globals.css caps all transition-duration to ~0), so no
                extra guard is needed here. */}
            <span className="relative flex size-6 items-center justify-center">
              <span
                className={cn(
                  "absolute h-px w-5 bg-current transition-transform duration-200",
                  sheetOpen ? "translate-y-0 rotate-45" : "-translate-y-1.5"
                )}
              />
              <span
                className={cn(
                  "absolute h-px w-5 bg-current transition-opacity duration-150",
                  sheetOpen && "opacity-0"
                )}
              />
              <span
                className={cn(
                  "absolute h-px w-5 bg-current transition-transform duration-200",
                  sheetOpen ? "translate-y-0 -rotate-45" : "translate-y-1.5"
                )}
              />
            </span>
          </SheetTrigger>
          <SheetContent side="right" overlayClassName="backdrop-blur-sm">
            <SheetHeader>
              <SheetTitle>Menu</SheetTitle>
            </SheetHeader>
            <nav className="flex flex-col">
              {NAV_LINKS.map((link) => (
                <SheetClose
                  key={link.href}
                  render={<Link href={link.href} />}
                  className="py-3 text-base font-medium text-foreground"
                  nativeButton={false}
                >
                  {link.label}
                </SheetClose>
              ))}
            </nav>
            <div className="border-t pt-4" />
            <div className="flex flex-col gap-3">
              <SheetClose
                render={<Link href="/contact" />}
                className="py-3 text-base font-medium text-foreground"
                nativeButton={false}
              >
                Talk to Sales
              </SheetClose>
              <SheetClose
                render={<Link href="/signup" />}
                className={cn(buttonVariants({ variant: "marketing-cta" }), "w-full")}
                nativeButton={false}
              >
                Get Started
              </SheetClose>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
