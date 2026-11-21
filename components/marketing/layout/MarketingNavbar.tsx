"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetClose } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark";
import { NavDropdown } from "./NavDropdown";
import { NAV_GROUPS, NAV_DIRECT, NAV_ORDER, PRIMARY_CTA, type NavGroup } from "./nav-data";

// Per SRS 0.3d: one nav rendered once per interface, via (marketing)/layout.tsx (and the marketing 404). Never render it inside a page.
// Fixed height at every scroll position: scrolling only fades a background layer in (opacity), so there is no layout shift. The
// "scrolled" state comes from a sentinel IntersectionObserver, not a scroll listener.
export function MarketingNavbar({ demoUrl }: { demoUrl: string }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setScrolled(!entry.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Route change closes every overlay (state adjusted during render: the documented "reset on prop change" pattern).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpenId(null);
    setSheetOpen(false);
  }

  // A pointer press outside the header closes an open dropdown (touch has no hover-leave).
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [openId]);

  const setGroup = (id: string) => (open: boolean) => setOpenId((cur) => (open ? id : cur === id ? null : cur));
  const linkCls = "inline-flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

  return (
    <>
      {/* Sentinel at the very top of the document: when it leaves the viewport the header background fades in. */}
      <div ref={sentinel} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-6" />
      {/* Same behaviour as the storefront bar: transparent at the top, a floating glass capsule once scrolled, the full bar while a menu or sheet is open. */}
      <header ref={headerRef} data-capsule={scrolled && !openId && !sheetOpen ? "true" : undefined} className="sf-nav fixed inset-x-0 top-0 z-50 h-20 print:hidden">
        <div
          aria-hidden="true"
          className={cn(
            "sf-nav-bar pointer-events-none absolute inset-0 border-b border-border/70 bg-background/95 shadow-[0_8px_24px_-16px_rgb(0_0_0/0.25)] backdrop-blur-xl motion-reduce:transition-none",
            openId || sheetOpen ? "opacity-100" : "opacity-0",
          )}
        />
        <span aria-hidden="true" className="sf-nav-pill pointer-events-none absolute inset-x-3 inset-y-2 mx-auto max-w-6xl rounded-full border border-black/5 bg-background/95 shadow-xl shadow-black/15 backdrop-blur-xl sm:inset-x-6" />
        <div className="relative mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <BrandMark />

          <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {NAV_ORDER.map((entry) =>
              entry.type === "group" ? (
                <NavDropdown key={entry.group.id} group={entry.group} pathname={pathname} open={openId === entry.group.id} onOpenChange={setGroup(entry.group.id)} />
              ) : (
                <Link
                  key={entry.href}
                  href={entry.href}
                  aria-current={pathname === entry.href ? "page" : undefined}
                  onClick={() => setOpenId(null)}
                  className={cn(linkCls, pathname === entry.href ? "text-primary-ink" : "text-foreground/80 hover:text-foreground")}
                >
                  {entry.label}
                </Link>
              ),
            )}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <a href={demoUrl} target="_blank" rel="noopener noreferrer" className={cn(linkCls, "hidden gap-1 text-foreground/80 hover:text-foreground xl:inline-flex")}>
              View demo
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <Link
              href={PRIMARY_CTA.href}
              className="mk-cta group inline-flex h-11 items-center gap-1.5 rounded-full bg-brand-action px-5 text-sm font-semibold text-white shadow-md shadow-primary/15 outline-none hover:bg-brand-action-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span>{PRIMARY_CTA.label}</span>
              <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none rtl:rotate-180" aria-hidden="true" />
            </Link>
          </div>

          {/* Tablet widths (sm to lg): the primary CTA stays one tap away next to the menu button. */}
          <Link href={PRIMARY_CTA.href} className="ms-auto hidden h-11 items-center rounded-full bg-brand-action px-4 text-sm font-semibold text-white outline-none hover:bg-brand-action-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:inline-flex lg:hidden">
            {PRIMARY_CTA.label}
          </Link>

          {/* Mobile: full-screen sheet. The base-ui Dialog supplies the focus trap, Esc, scroll lock, inert/aria-hidden background and focus restore. */}
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger
              aria-label="Open menu"
              className="relative inline-flex size-11 items-center justify-center rounded-lg text-foreground outline-none hover:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            >
              <span className="relative flex size-6 items-center justify-center" aria-hidden="true">
                <span className="absolute h-0.5 w-5 -translate-y-1.5 rounded-full bg-current" />
                <span className="absolute h-0.5 w-5 rounded-full bg-current" />
                <span className="absolute h-0.5 w-5 translate-y-1.5 rounded-full bg-current" />
              </span>
            </SheetTrigger>
            <SheetContent side="right" overlayClassName="backdrop-blur-sm" className="gap-0 p-0 sm:max-w-none">
              <SheetHeader className="border-b border-border/70 py-3 ps-5 pe-16">
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <BrandMark />
              </SheetHeader>
              <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-5 py-6">
                <MobileGroup group={NAV_GROUPS[0]} pathname={pathname} />
                <ul className="mt-1">
                  {NAV_DIRECT.map((d) => (
                    <li key={d.href}>
                      <SheetClose
                        render={<Link href={d.href} aria-current={pathname === d.href ? "page" : undefined} />}
                        nativeButton={false}
                        className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-lg font-semibold tracking-tight text-foreground hover:bg-secondary/10 aria-[current=page]:text-primary-ink"
                      >
                        <d.icon className="size-5 text-primary-ink" aria-hidden="true" />
                        {d.label}
                      </SheetClose>
                    </li>
                  ))}
                </ul>
                {NAV_GROUPS.slice(1).map((g) => (
                  <MobileGroup key={g.id} group={g} pathname={pathname} className="mt-6" />
                ))}
              </nav>
              <div className="flex flex-col gap-3 border-t border-border/70 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <SheetClose
                  render={<Link href={PRIMARY_CTA.href} />}
                  nativeButton={false}
                  className="mk-cta inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-action text-base font-semibold text-white hover:bg-brand-action-hover"
                >
                  {PRIMARY_CTA.label}
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </SheetClose>
                <a href={demoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-full border border-border bg-background text-base font-semibold text-foreground hover:bg-secondary/10">
                  View demo store
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>
    </>
  );
}

function MobileGroup({ group, pathname, className }: { group: NavGroup; pathname: string; className?: string }) {
  return (
    <section aria-labelledby={`m-${group.id}`} className={className}>
      <h2 id={`m-${group.id}`} className="px-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        {group.label}
      </h2>
      <ul className="mt-2">
        {group.items.map((item) => (
          <li key={item.href}>
            <SheetClose
              render={<Link href={item.href} aria-current={pathname === item.href ? "page" : undefined} />}
              nativeButton={false}
              className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-lg font-semibold tracking-tight text-foreground hover:bg-secondary/10 aria-[current=page]:text-primary-ink"
            >
              <item.icon className="size-5 text-primary-ink" aria-hidden="true" />
              {item.label}
            </SheetClose>
          </li>
        ))}
      </ul>
    </section>
  );
}
