"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Container } from "@/components/shared/Container";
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
  const scrolled = useScrolled(40);
  // Transparent-over-hero only applies on `/` — every other Marketing Site page has no
  // atmospheric gradient hero to blend into, so the navbar is solid from first paint there,
  // per this sub-module's own standing rule every later 4.x page assumes.
  const isHome = pathname === "/";
  const isTransparent = isHome && !scrolled;

  return (
    <header
      className={cn(
        "sticky top-0 z-50 h-16 transition-colors duration-200",
        isTransparent
          ? "bg-transparent"
          : "border-b bg-background/80 backdrop-blur-lg"
      )}
    >
      <Container className="flex h-16 items-center justify-between">
        <Link href="/" className="flex h-8 items-center text-lg font-bold tracking-tight lg:h-8">
          AgroSphere
        </Link>

        <nav className="hidden items-center gap-8 lg:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <Link
            href="/contact"
            className="text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
          >
            Talk to Sales
          </Link>
          <Button variant="marketing-cta" render={<Link href="/signup" />} nativeButton={false}>
            Get Started
          </Button>
        </div>

        <Sheet>
          <SheetTrigger
            render={
              <Button variant="ghost" size="icon" aria-label="Open menu" className="lg:hidden" />
            }
          >
            <Menu className="size-6" />
          </SheetTrigger>
          <SheetContent side="right">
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
      </Container>
    </header>
  );
}
