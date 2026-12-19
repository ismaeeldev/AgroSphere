"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Menu, X, ShoppingCart, Sparkles, LogOut, Package, User as UserIcon, ArrowRight, Calculator, FlaskConical, Sprout } from "lucide-react";
import { getCategoryVisual } from "@/lib/storefront/category-visuals";
import type { StorefrontCategory } from "@/lib/storefront/chrome-data";
import { buttonVariants } from "@/components/ui/button-variants";
import { NAV_LINKS } from "@/constants";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { LockedRegion } from "@/components/storefront/edit/LockedRegion";
import type { ResolvedLink } from "@/lib/cms/nav-model";
import { Container } from "@/components/shared/Container";
import { UserMenu } from "@/components/shared/UserMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import dynamic from "next/dynamic";
import { toast } from "@/lib/toast";
import { BrandMark } from "./BrandMark";
import { MiniCartSheet } from "./MiniCartSheet";
// Search and the mini-cart panel are only needed after a click: their code (Base UI dialog, server actions, suggest UI) loads on demand.
const InstantSearch = dynamic(() => import("./InstantSearch").then((m) => m.InstantSearch), { ssr: false });
import { useScrolled } from "@/hooks/shared/useScrolled";
import { useNavScrollProgress } from "@/hooks/shared/useNavScrollProgress";
import { splitWordmark } from "@/lib/storefront/wordmark";
import { customerLogout } from "@/app/(storefront)/actions";

// Module 7.1 — the EXISTING single-tenant navbar (relocated by Module 1.4), wired to tenant data.
// Structure, layout, motion and the mobile drawer are preserved; what changed:
//  1. Logo/wordmark come from the tenant (`brand`), not a hardcoded "AgroSphere" + Leaf.
//  2. Every hardcoded brand hex (dark-glass, secondary, mid and primary greens) now reads the
//     --tenant-* CSS custom properties app/(storefront)/layout.tsx sets on the chrome root
//     (lib/storefront/tenant-theme.ts → storefrontThemeCssVars).
//  3. Session state comes from the server-classified `customer` prop (tenant-auth.ts session
//     with NO staff role — see lib/storefront/customer-session.ts), rendered through Module 1.5's
//     shared UserMenu. The old cookie-based AuthContext is no longer read here. A staff member's
//     session arrives as customer = null and therefore sees Log in / Sign Up.
//  4. The cart badge shows `cartCount` from getCartItemCount (Module 7.4 contract, stubbed to 0),
//     not the old CartContext's client-only demo state.
//  5. a11y: Link-wrapping-<Button> (two tab stops per control, invalid <a><button> nesting)
//     replaced by Links styled with buttonVariants; visible focus rings on every control;
//     the mobile toggle carries aria-label/aria-expanded/aria-controls.

export type StorefrontNavbarProps = {
  brand: { name: string; logoUrl: string | null };
  customer: { name: string; email: string } | null;
  cartCount: number;
  /** SF-C: the store's shoppable categories (mega menu + instant search). */
  categories?: StorefrontCategory[];
  /** Module 9.6: optional pages the tenant disabled (PageConfig.isEnabled=false) - their links are omitted. */
  hiddenPageKeys?: string[];
  /** The AI chatbot is live for this store (plan + toggle). /chatbot redirects Home otherwise, so its links are hidden. */
  chatLive?: boolean;
  /** Crop diagnosis (/diagnose) is Business-plan only; its entry is hidden below that, like /chatbot when not live. */
  diagnoseLive?: boolean;
  /** 17.10 10.4: the resolved header menu (lib/cms/nav-model resolveHeaderNav). Absent = the built-in NAV_LINKS (legacy callers / tests). */
  navItems?: ResolvedLink[];
  /** 17.10 10.4: the optional extra header button (label + typed link), or none. */
  cta?: { name: string; href: string; external: boolean } | null;
  /** 17.10 10.4: edit-mode attributes of the header section (undefined for every visitor: nothing is added to the HTML). */
  edit?: SectionEdit;
};

// Fetch the search chunk on intent AND once the page is idle, so the first keystrokes after a click are never typed into a not-yet-mounted input.
const warmSearch = () => void import("./InstantSearch");
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export function StorefrontNavbar({ brand, customer, cartCount, categories = [], hiddenPageKeys = [], chatLive = false, diagnoseLive = false, navItems, cta = null, edit }: StorefrontNavbarProps) {
  // Module 9.6: NAV_LINKS entries carry a pageKey; the 4 toggleable pages drop out when disabled.
  const baseLinks = NAV_LINKS.filter((l) => !("pageKey" in l && l.pageKey && hiddenPageKeys.includes(l.pageKey)));
  const legacyLinks = diagnoseLive ? [...baseLinks, { name: "Diagnose", href: "/diagnose" }] : baseLinks;
  const navLinks: { name: string; href: string; external?: boolean; editIndex?: number | null }[] = navItems ?? legacyLinks;
  const editMode = !!edit;
  // (The original's `isScrolled` scroll listener was removed: its state was never read by any
  // className — the header has always rendered the same solid treatment at every scroll offset.)
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(warmSearch, 2500);
    return () => window.clearTimeout(id);
  }, []);
  // Same floating-capsule transition as the marketing site: full-width bar at the top, a rounded
  // glass pill once scrolled (never while the mobile drawer is open).
  const scrolledRaw = useScrolled(48, 12);
  const capsule = scrolledRaw && !isMobileMenuOpen;
  const [searchOpen, setSearchOpen] = useState(false);
  // Transparent, white-text bar over the Home hero photo until the page scrolls (marketing-site feel).
  const onHero = pathname === "/" && !scrolledRaw && !isMobileMenuOpen;
  const [wordmarkHead, wordmarkTail] = splitWordmark(brand.name);

  const linkActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  const headerRef = useRef<HTMLElement>(null);
  useNavScrollProgress(headerRef);
  // SF-C mega menu: an absolutely positioned overlay under the fixed header (opens on hover / focus-within, Escape closes). Never in flow.
  const [megaOpen, setMegaOpen] = useState(false);
  // Hover intent: a short close delay lets the pointer cross the gap between the link and the panel (and a slightly diagonal path) without closing it.
  const megaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Opens only after the pointer has really rested on the link/panel (90ms), so sweeping across the bar or grazing past does not flash the menu.
  const openMega = () => { if (megaTimer.current) clearTimeout(megaTimer.current); megaTimer.current = setTimeout(() => setMegaOpen(true), 90); };
  const closeMegaSoon = () => { if (megaTimer.current) clearTimeout(megaTimer.current); megaTimer.current = setTimeout(() => setMegaOpen(false), 220); };

  // While the mobile drawer is open: Escape closes it (focus returns to the toggle), and Tab /
  // Shift+Tab are trapped inside the header (logo, cart, toggle, drawer) so keyboard focus can
  // never land on page content hidden behind the drawer (Pass IV item 14 — previously the 10th
  // Tab stop escaped into the page's category filter buttons under the open drawer).
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMobileMenuOpen(false);
        document.getElementById("storefront-mobile-menu-toggle")?.focus();
        return;
      }
      if (e.key !== "Tab" || !headerRef.current) return;
      const focusables = Array.from(
        headerRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])")
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && headerRef.current.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobileMenuOpen]);

  // Logout: the server action only signs out; the HARD navigation to this storefront's home is
  // done here (see app/(storefront)/actions.ts for why a server-side redirect lands on the wrong
  // host), which also drops the client router cache of logged-in renders.
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await customerLogout();
      window.location.assign("/");
    } catch {
      setLoggingOut(false);
      toast.error("Couldn't log you out - check your connection and try again.");
    }
  };

  // Closing the search overlay (Esc, backdrop, submit) hands focus back to the control that opened it.
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  // The desktop and the mobile header each render their own trigger (only one is visible), so the ref alone is the hidden one at 375px.
  const focusSearchTrigger = () => {
    const visible = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-label="Search products"]')).find((b) => b.offsetParent !== null);
    (visible ?? searchTriggerRef.current)?.focus();
  };
  const closeSearch = () => {
    setSearchOpen(false);
    focusSearchTrigger();
  };
  // D-005: the search dialog is aria-modal, so Escape must work wherever focus is (it used to be an onKeyDown on the dialog node, dead
  // once focus left it) and Tab must stay inside it instead of walking into the page hidden behind the overlay.
  const searchDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSearchOpen(false);
        focusSearchTrigger();
        return;
      }
      const root = searchDialogRef.current;
      if (e.key !== "Tab" || !root) return;
      const focusables = Array.from(root.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled])")).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0); // V-002: the suggestion option buttons are tabIndex -1; counting one as "last" let Tab leave the dialog for the page behind it
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && root.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  const cartLabel = cartCount > 0 ? `Cart, ${cartCount} item${cartCount === 1 ? "" : "s"}` : "Cart";

  return (
    <>
    <header
      ref={headerRef}
      data-on-hero={onHero ? "true" : undefined}
      data-hero-page={pathname === "/" ? "true" : undefined}
      data-capsule={capsule ? "true" : undefined}
      data-nav-lock={isMobileMenuOpen ? "true" : undefined}
      className="site-fixed-top-chrome sf-nav fixed left-0 right-0 z-50 h-20 [--wrap-full:80rem] [--wrap-cap:61rem] xl:[--wrap-cap:72rem] 2xl:[--wrap-full:88rem]"
    >
      {/* SF-C-01: the header box is CONSTANT (fixed, h-20) at every scroll phase. The bar and the capsule are two stacked
          background layers that cross-fade with opacity/transform only, so scrolling can never move or resize anything. */}
      <span aria-hidden="true" className={cn("sf-nav-bar pointer-events-none absolute inset-0", pathname !== "/" && "backdrop-blur-md", onHero ? "border-white/10 bg-transparent" : "border-black/5 bg-white/80")} />
      <span aria-hidden="true" className="sf-nav-pill pointer-events-none absolute inset-x-1 inset-y-2 mx-auto rounded-full border border-black/5 bg-white shadow-xl shadow-black/15 backdrop-blur-xl sm:inset-x-1.5" />
      <Container className="sf-nav-wrap relative flex h-full items-center justify-between gap-4">
        {/* Logo */}
        {/* min-w-0 + truncate: a long tenant name ("Green Valley Agro") must shrink, never push
            the mobile cart/menu controls off-screen (Pass IV: at 390px the toggle sat at x=415). */}
        <LockedRegion regionId="logo" label="Logo" editMode={editMode}>
        <Link href="/" className={cn("group mr-3 flex min-h-11 shrink-0 items-center gap-2.5 rounded-md", FOCUS_RING)}>
          {brand.logoUrl ? (
            // Plain <img>: tenant logos are arbitrary Cloudinary URLs (Module 9.6), which
            // next/image would need a remotePatterns entry per host for.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoUrl} alt={brand.name} className="h-9 w-auto max-w-[140px] sm:max-w-[180px] object-contain" />
          ) : (
            <>
              <BrandMark className="h-10 w-10 sm:h-11 sm:w-11" />
              <span className="flex min-w-0 flex-col leading-none" title={brand.name}>
                <span className="max-w-[9.5rem] truncate text-[15px] font-extrabold tracking-tight text-primary-ink sm:max-w-[13rem] sm:text-[17px]">{wordmarkTail ? wordmarkHead.trim() : brand.name}</span>
                {wordmarkTail && <span className="mt-1 max-w-[9.5rem] truncate text-[11px] font-bold uppercase tracking-[0.26em] text-primary-ink brand-wordmark-tail sm:max-w-[13rem] sm:text-[11px]">{wordmarkTail}</span>}
              </span>
            </>
          )}
        </Link>
        </LockedRegion>

        {/* Desktop Navigation — xl+ only. At md/lg (768-1279px) the original md breakpoint crammed a
            tenant wordmark + 5 links + 4 actions into one row: links wrapped to two lines, the logo
            was overlapped at 768px and Sign Up clipped off-screen (Pass IV width sweep). Below xl
            the compact bar + drawer is used instead. */}
        <nav aria-label="Main" className={cn("hidden h-full min-w-0 flex-1 items-center justify-center gap-4 xl:flex")}>
          {navLinks.map((link) => {
            const active = linkActive(link.href);
            const mega = link.href === "/products" && categories.length > 0;
            const linkClass = cn(
              "relative whitespace-nowrap rounded-sm pb-0.5 text-sm font-medium transition-colors after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-full after:origin-left after:bg-[color:var(--secondary)] after:transition-transform",
              active ? "text-primary-ink after:scale-x-100" : "text-foreground/75 after:scale-x-0 hover:text-primary-ink hover:after:scale-x-100",
              FOCUS_RING
            );
            const ei = link.editIndex;
            const itemAttrs = typeof ei === "number" ? attrsFor(edit, `item:navItems:${ei}`) : {};
            const labelAttrs = typeof ei === "number" ? attrsFor(edit, `list:navItems:${ei}:label`) : {};
            const linkEl = link.external ? (
              <a key={`${link.href}|${link.name}`} href={link.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={linkClass} {...itemAttrs}>
                <span className="relative" {...labelAttrs}>{link.name}</span>
              </a>
            ) : (
              <Link
                key={`${link.href}|${link.name}`}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={linkClass}
                {...itemAttrs}
              >
                <span className="relative" {...labelAttrs}>{link.name}</span>
              </Link>
            );
            if (!mega) return linkEl;
            return (
              <div
                key={`${link.href}|${link.name}`}
                className="flex items-center" /* hover area = the link itself (NOT the full bar height); not positioned: the panel anchors to the header container and centres under the bar */
                onMouseEnter={openMega}
                onMouseLeave={closeMegaSoon}
                onFocus={() => setMegaOpen(true)}
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMegaOpen(false); }}
                onKeyDown={(e) => { if (e.key === "Escape") setMegaOpen(false); }}
              >
                {linkEl}
                <div role="group" aria-label="Product categories" hidden={!megaOpen} className="sf-mega absolute inset-x-0 top-[calc(100%-2px)] z-10 mx-auto w-[min(58rem,calc(100vw-3rem))]">
                  <div className="max-h-[calc(100vh-7rem)] overflow-y-auto rounded-[20px] border border-black/10 bg-white p-5 text-foreground shadow-[0_18px_40px_-16px_rgba(0,0,0,0.25)] ring-1 ring-black/5 dark:bg-card">
                    {/* Top Bar */}
                    <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5 px-1">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-800">
                          <Sprout className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Shop by crop need</p>
                          <p className="text-[11px] font-medium text-slate-500">Formulations, biologicals & crop nutrients</p>
                        </div>
                      </div>
                      <Link href="/products" onClick={() => setMegaOpen(false)} className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-emerald-700 hover:shadow active:scale-95", FOCUS_RING)}>
                        <span>All products</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>

                    {/* Main Layout: 8-col category grid + 4-col spotlight quick card */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
                      {/* Left: Category Cards Grid */}
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-8">
                        {categories.map((c) => {
                          const visual = getCategoryVisual(c);
                          const Icon = visual.Icon;
                          return (
                            <Link
                              key={c.id}
                              href={`/products?category=${encodeURIComponent(c.id)}`}
                              onClick={() => setMegaOpen(false)}
                              title={c.name}
                              className={cn(
                                "group/cat relative flex items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-slate-50/80 p-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50/70 hover:shadow-md dark:border-border dark:bg-muted/40 dark:hover:bg-muted",
                                FOCUS_RING
                              )}
                            >
                              {/* Visual Thumbnail: Real image + icon overlay badge */}
                              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-slate-200 shadow-sm">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={visual.image}
                                  alt=""
                                  width={48}
                                  height={48}
                                  decoding="async"
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover/cat:scale-110"
                                />
                                <span className="absolute inset-0 flex items-end p-1">
                                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white text-emerald-900 shadow-sm">
                                    <Icon className="h-3 w-3" aria-hidden="true" />
                                  </span>
                                </span>
                              </div>

                              {/* Text info */}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate text-[13.5px] font-extrabold text-slate-900 group-hover/cat:text-emerald-900 dark:text-foreground">
                                    {c.name}
                                  </p>
                                </div>
                                <p className="truncate text-[11px] font-medium text-slate-500 group-hover/cat:text-emerald-800/90 dark:text-muted-foreground">
                                  {visual.description}
                                </p>
                              </div>

                              {/* Subtle arrow on hover */}
                              <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 opacity-0 transition-all duration-200 group-hover/cat:opacity-100 group-hover/cat:translate-x-0.5 group-hover/cat:text-emerald-600 mr-1" aria-hidden="true" />
                            </Link>
                          );
                        })}
                      </div>

                      {/* Right: Featured Agronomy Tool Spotlight */}
                      <div className="flex flex-col justify-between rounded-2xl bg-[#0a3a1c] p-4 text-white shadow-md relative overflow-hidden border border-white/10 lg:col-span-4">
                        <div>
                          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300 backdrop-blur-md mb-2 border border-white/15">
                            <Calculator className="h-3 w-3" aria-hidden="true" />
                            <span>Precision Tool</span>
                          </div>
                          <h4 className="text-sm font-extrabold text-white leading-tight">
                            Dose Calculator
                          </h4>
                          <p className="mt-1.5 text-xs text-white/80 leading-relaxed">
                            Work out exact formulation rates, tank volumes, and cost per acre for your crops.
                          </p>
                        </div>
                        <div className="mt-4 pt-3.5 border-t border-white/15 flex flex-col gap-2">
                          <Link
                            href="/precision-dose"
                            onClick={() => setMegaOpen(false)}
                            className="inline-flex items-center justify-between rounded-xl bg-[#22c55e] px-4 py-2.5 text-xs font-bold text-[#052e16] shadow-md transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98]"
                          >
                            <span>Open Calculator</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Quick Tools Strip */}
                    <div className="mt-4 -mx-1 -mb-1 flex items-center justify-between rounded-2xl bg-slate-100/80 px-4 py-2.5 text-xs text-slate-700 dark:bg-muted/50 dark:text-muted-foreground border border-slate-200/60">
                      <div className="flex items-center gap-5">
                        <Link href="/products" onClick={() => setMegaOpen(false)} className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-emerald-700 dark:text-slate-200">
                          <Package className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> All Formulations
                        </Link>
                        <Link href="/precision-dose" onClick={() => setMegaOpen(false)} className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-emerald-700 dark:text-slate-200">
                          <Calculator className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Dose Calculator
                        </Link>
                        {diagnoseLive && (
                          <Link href="/diagnose" onClick={() => setMegaOpen(false)} className="inline-flex items-center gap-1.5 font-bold text-slate-800 hover:text-emerald-700 dark:text-slate-200">
                            <FlaskConical className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Leaf Diagnosis
                          </Link>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500">Press Esc to close</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        {/* Desktop Actions */}
        <LockedRegion regionId="icons" label="Search, cart and account" editMode={editMode}>
        <div className="hidden shrink-0 items-center gap-3 xl:flex">
          <button ref={searchTriggerRef} type="button" aria-label="Search products" aria-haspopup="dialog" onPointerEnter={warmSearch} onFocus={warmSearch} onClick={() => setSearchOpen(true)} className={cn("flex h-11 w-11 items-center justify-center rounded-full text-foreground/75 transition-all duration-300 hover:bg-primary/8 hover:text-primary-ink", FOCUS_RING)}><Search className="h-5 w-5" aria-hidden="true" /></button>

          {/* Green Pill Cart Button matching mockup */}
          <MiniCartSheet
            cartCount={cartCount}
            triggerLabel={cartLabel}
            triggerClassName="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-md transition-[box-shadow,opacity] duration-200 hover:opacity-95 hover:shadow-lg active:scale-95"
            trigger={
              <>
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                <span key={cartCount} className="sf-bump min-w-[1ch] tabular-nums">{cartCount}</span>
              </>
            }
          />

          {chatLive && (
            <Link
              href="/chatbot" aria-label="Consult AI"
              className={cn(
                buttonVariants(),
                "h-10 gap-2 rounded-full border px-4 text-xs font-semibold transition-all duration-300 active:scale-[0.98]",
                onHero
                  ? "border-emerald-300/70 bg-emerald-400/15 text-white shadow-[0_0_18px_-2px_rgba(74,222,128,0.75)] hover:bg-emerald-400/25 hover:shadow-[0_0_26px_-2px_rgba(74,222,128,0.9)]"
                  : "border-emerald-500/60 bg-emerald-50 text-emerald-700 shadow-[0_0_16px_-2px_rgba(34,197,94,0.65)] hover:bg-emerald-100 hover:shadow-[0_0_24px_-2px_rgba(34,197,94,0.85)]",
                FOCUS_RING
              )}
            >
              <Sparkles className="animate-sparkle h-3.5 w-3.5 text-current" aria-hidden="true" />
              <span className="sr-only">Consult AI</span>
            </Link>
          )}
          {cta && (
            cta.external ? (
              <a href={cta.href} target="_blank" rel="noopener noreferrer nofollow ugc" data-testid="header-cta" className={cn(buttonVariants({ variant: "outline" }), "whitespace-nowrap font-semibold", FOCUS_RING)}>{cta.name}</a>
            ) : (
              <Link href={cta.href} data-testid="header-cta" className={cn(buttonVariants({ variant: "outline" }), "whitespace-nowrap font-semibold", FOCUS_RING)}>{cta.name}</Link>
            )
          )}
          <div className="mx-1 h-5 w-px bg-black/10" aria-hidden="true" />

          {customer ? (
            <div className="flex items-center gap-3">
              <UserMenu
                userName={customer.name}
                userEmail={customer.email}
                triggerClassName="focus-visible:ring-[color:var(--ring)] focus-visible:ring-offset-2"
              >
                <DropdownMenuItem render={<Link href="/profile" />}>
                  <UserIcon className="size-4" />
                  My Profile
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/profile/orders" />}>
                  <Package className="size-4" />
                  My Orders
                </DropdownMenuItem>
                <form action={handleLogout}>
                  <DropdownMenuItem nativeButton render={<button type="submit" className="w-full" disabled={loggingOut} aria-busy={loggingOut} />}>
                    <LogOut className="size-4" />
                    {loggingOut ? "Logging out..." : "Log out"}
                  </DropdownMenuItem>
                </form>
              </UserMenu>
            </div>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "ghost" }),
                  "text-foreground/85 hover:text-primary-ink hover:bg-primary/5 font-semibold transition-all duration-200",
                  FOCUS_RING
                )}
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className={cn(
                  buttonVariants(),
                  "btn-shimmer bg-gradient-to-r from-primary via-primary-mid to-primary font-semibold text-primary-foreground shadow-md transition-all duration-300 hover:scale-[1.04] hover:shadow-lg active:scale-[0.97]",
                  FOCUS_RING
                )}
              >
                Sign Up
              </Link>
            </>
          )}
        </div>
        </LockedRegion>

        {/* Mobile bar: cart (always reachable with its badge, not only inside the drawer) + menu
            toggle. Both are 44px touch targets and never shrink. */}
        <div className="xl:hidden flex shrink-0 items-center gap-1 -mr-2.5">
          <button type="button" aria-label="Search products" aria-haspopup="dialog" onPointerEnter={warmSearch} onFocus={warmSearch} onClick={() => setSearchOpen(true)} className={cn("flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:text-primary-ink", FOCUS_RING)}>
            <Search className="h-5 w-5" aria-hidden="true" />
          </button>
          <MiniCartSheet
            cartCount={cartCount}
            triggerLabel={cartLabel}
            triggerClassName="relative flex h-11 w-11 items-center justify-center rounded-md text-foreground transition-colors hover:text-primary-ink"
            trigger={
              <>
                <ShoppingCart className="h-5 w-5" aria-hidden="true" />
                {cartCount > 0 && (
                  <span key={cartCount} aria-hidden="true" className="sf-bump absolute right-0.5 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-card px-1 text-[11px] font-bold tabular-nums text-primary-ink">
                    {cartCount}
                  </span>
                )}
              </>
            }
          />
          <button
            id="storefront-mobile-menu-toggle"
            type="button"
            aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={isMobileMenuOpen}
            aria-controls="storefront-mobile-menu"
            className={cn("flex h-11 w-11 items-center justify-center rounded-md transition-colors hover:text-primary-ink text-foreground", FOCUS_RING)}
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          >
            <span key={isMobileMenuOpen ? "x" : "m"} className="sf-fade-in flex">
              {isMobileMenuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
            </span>
          </button>
        </div>
        <span aria-hidden="true" className="sf-nav-progress pointer-events-none absolute inset-x-8 bottom-0 h-[3px] origin-left rounded-full bg-gradient-to-r from-secondary via-primary-mid to-primary" />
      </Container>

      {/* Mobile Menu */}
      {isMobileMenuOpen && (
          <div
            id="storefront-mobile-menu"
            className="sf-fade-up xl:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto border-b bg-card shadow-lg"
          >
            <Container className="py-4 flex flex-col gap-4">
              {navLinks.map((link, i) => {
                const mobileClass = cn(
                  "animate-menu-in flex min-h-11 items-center rounded-sm border-b border-l-2 border-b-border/50 py-2.5 pl-3 text-base font-medium transition-colors",
                  linkActive(link.href) ? "border-l-primary bg-primary/5 text-primary-ink" : "border-l-transparent text-foreground",
                  FOCUS_RING
                );
                return link.external ? (
                  <a key={`${link.href}|${link.name}`} href={link.href} target="_blank" rel="noopener noreferrer nofollow ugc" style={{ animationDelay: `${i * 55}ms` }} className={mobileClass} onClick={() => setIsMobileMenuOpen(false)}>
                    {link.name}
                  </a>
                ) : (
                  <Link
                    key={`${link.href}|${link.name}`}
                    href={link.href}
                    style={{ animationDelay: `${i * 55}ms` }}
                    aria-current={linkActive(link.href) ? "page" : undefined}
                    className={mobileClass}
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    {link.name}
                  </Link>
                );
              })}
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => { setIsMobileMenuOpen(false); setSearchOpen(true); }}
                className={cn("flex min-h-11 w-full items-center gap-2 rounded-sm border-b border-border/50 py-2 pl-3.5 text-left text-base font-medium text-foreground transition-colors", FOCUS_RING)}
              >
                <Search className="h-4 w-4 text-primary-ink" aria-hidden="true" />
                Search products
              </button>
              <Link
                href="/cart"
                aria-label={cartLabel}
                className={cn("flex min-h-11 items-center justify-between text-base font-medium text-foreground py-2 pl-3.5 border-b border-border/50 transition-colors rounded-sm", FOCUS_RING)}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span>Cart</span>
                {cartCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                  >
                    {cartCount}
                  </span>
                )}
              </Link>
              <div className="flex flex-col gap-2 py-2">
                {cta && (
                  cta.external ? (
                    <a href={cta.href} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={() => setIsMobileMenuOpen(false)} className={cn(buttonVariants({ variant: "outline" }), "w-full", FOCUS_RING)}>{cta.name}</a>
                  ) : (
                    <Link href={cta.href} onClick={() => setIsMobileMenuOpen(false)} className={cn(buttonVariants({ variant: "outline" }), "w-full", FOCUS_RING)}>{cta.name}</Link>
                  )
                )}
                {chatLive && (
                  <Link
                    href="/chatbot"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={cn(
                      buttonVariants(),
                      "w-full bg-[color:var(--primary)] hover:bg-[color:var(--primary)]/90 text-primary-foreground font-bold gap-2",
                      FOCUS_RING
                    )}
                  >
                    <Sparkles className="h-4 w-4 text-[color:var(--secondary)]" aria-hidden="true" />
                    Consult AI Assistant
                  </Link>
                )}
                {customer ? (
                  <div className="flex flex-col gap-2 mt-2">
                    <div className="flex items-center gap-3 p-3 bg-muted rounded-xl border border-border">
                      <div
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground"
                      >
                        {customer.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-bold text-foreground">{customer.name}</span>
                        <span className="truncate text-xs text-muted-foreground">{customer.email}</span>
                      </div>
                    </div>
                    <Link
                      href="/profile"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={cn(buttonVariants({ variant: "outline" }), "w-full", FOCUS_RING)}
                    >
                      My Profile
                    </Link>
                    <Link
                      href="/profile/orders"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={cn(buttonVariants({ variant: "outline" }), "w-full", FOCUS_RING)}
                    >
                      My Orders
                    </Link>
                    <form action={handleLogout}>
                      <button
                        type="submit"
                        disabled={loggingOut}
                        aria-busy={loggingOut}
                        className={cn(buttonVariants({ variant: "outline" }), "w-full border-destructive/30 text-destructive hover:bg-destructive/10 disabled:opacity-60", FOCUS_RING)}
                      >
                        {loggingOut ? "Logging out..." : "Log out"}
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="flex items-center gap-4 mt-2">
                    <Link
                      href="/login"
                      className={cn(buttonVariants({ variant: "ghost" }), "flex-1", FOCUS_RING)}
                      onClick={() => setIsMobileMenuOpen(false)}
                    >
                      Log in
                    </Link>
                    <Link
                      href="/signup"
                      className={cn(
                        buttonVariants(),
                        "flex-1 bg-primary text-primary-foreground hover:bg-primary/90",
                        FOCUS_RING
                      )}
                      onClick={() => setIsMobileMenuOpen(false)}
                    >
                      Sign Up
                    </Link>
                  </div>
                )}
              </div>
            </Container>
          </div>
      )}
    </header>

      {searchOpen && (
        <div
          className="sf-fade-in fixed inset-0 z-[60] flex items-start justify-center bg-black/45 px-4 pt-[18vh] backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeSearch(); }}
          ref={searchDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Search products"
        >
          <div className="sf-fade-up flex w-full justify-center">
            <InstantSearch categories={categories} onNavigate={() => setSearchOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
