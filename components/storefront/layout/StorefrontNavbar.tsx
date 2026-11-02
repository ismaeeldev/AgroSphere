"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ShoppingCart, Leaf, Sparkles, LogOut, Package, User as UserIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { NAV_LINKS } from "@/constants";
import { Container } from "@/components/shared/Container";
import { UserMenu } from "@/components/shared/UserMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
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
  /** Module 9.6: optional pages the tenant disabled (PageConfig.isEnabled=false) - their links are omitted. */
  hiddenPageKeys?: string[];
};

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function StorefrontNavbar({ brand, customer, cartCount, hiddenPageKeys = [] }: StorefrontNavbarProps) {
  // Module 9.6: NAV_LINKS entries carry a pageKey; the 4 toggleable pages drop out when disabled.
  const navLinks = NAV_LINKS.filter((l) => !("pageKey" in l && l.pageKey && hiddenPageKeys.includes(l.pageKey)));
  // (The original's `isScrolled` scroll listener was removed: its state was never read by any
  // className — the header has always rendered the same solid treatment at every scroll offset.)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const pathname = usePathname();
  const [wordmarkHead, wordmarkTail] = splitWordmark(brand.name);

  const linkActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  const headerRef = useRef<HTMLElement>(null);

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
  const handleLogout = async () => {
    await customerLogout();
    window.location.assign("/");
  };

  const cartLabel = cartCount > 0 ? `Cart, ${cartCount} item${cartCount === 1 ? "" : "s"}` : "Cart";

  return (
    <header
      ref={headerRef}
      className={cn(
        "site-fixed-top-chrome fixed left-0 right-0 z-50 h-16",
        "border-b border-white/10 bg-primary-glass/95 shadow-sm backdrop-blur-lg"
      )}
    >
      <Container className="flex h-full items-center justify-between gap-4">
        {/* Logo */}
        {/* min-w-0 + truncate: a long tenant name ("Green Valley Agro") must shrink, never push
            the mobile cart/menu controls off-screen (Pass IV: at 390px the toggle sat at x=415). */}
        <Link href="/" className={cn("group flex shrink-0 items-center gap-2 rounded-md", FOCUS_RING)}>
          {brand.logoUrl ? (
            // Plain <img>: tenant logos are arbitrary Cloudinary URLs (Module 9.6), which
            // next/image would need a remotePatterns entry per host for.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoUrl} alt={brand.name} className="h-9 w-auto max-w-[140px] sm:max-w-[180px] object-contain" />
          ) : (
            <>
              <Leaf className="h-7 w-7 sm:h-8 sm:w-8 shrink-0 text-[color:var(--secondary)] transition-transform group-hover:scale-110" aria-hidden="true" />
              <span className="max-w-[9.5rem] truncate text-lg font-bold tracking-tight text-white sm:max-w-[14rem] sm:text-xl xl:max-w-[18rem]" title={brand.name}>
                {wordmarkHead}
                {wordmarkTail && <span className="text-[color:var(--secondary)]">{wordmarkTail}</span>}
              </span>
            </>
          )}
        </Link>

        {/* Desktop Navigation — xl+ only. At md/lg (768-1279px) the original md breakpoint crammed a
            tenant wordmark + 5 links + 4 actions into one row: links wrapped to two lines, the logo
            was overlapped at 768px and Sign Up clipped off-screen (Pass IV width sweep). Below xl
            the compact bar + drawer is used instead. */}
        <nav aria-label="Main" className="hidden min-w-0 flex-1 items-center justify-center gap-5 xl:flex">
          {navLinks.map((link) => {
            const active = linkActive(link.href);
            return (
              <Link
                key={link.name}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative whitespace-nowrap rounded-sm pb-0.5 text-sm font-medium transition-colors after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-full after:origin-left after:bg-[color:var(--secondary)] after:transition-transform",
                  active ? "text-white after:scale-x-100" : "text-white/80 after:scale-x-0 hover:text-white hover:after:scale-x-100",
                  FOCUS_RING
                )}
              >
                {link.name}
              </Link>
            );
          })}
        </nav>

        {/* Desktop Actions */}
        <div className="hidden shrink-0 items-center gap-3 xl:flex">
          <Link
            href="/cart"
            aria-label={cartLabel}
            className={cn(
              "relative group rounded-md transition-colors hover:text-[color:var(--secondary)] text-white/80",
              FOCUS_RING
            )}
          >
            <ShoppingCart className="h-5 w-5 transition-transform group-hover:scale-110" aria-hidden="true" />
            <AnimatePresence>
              {cartCount > 0 && (
                <motion.span
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  key={cartCount} // Forces re-animation on change
                  aria-hidden="true"
                  className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--secondary)] px-1 text-[10px] font-bold text-secondary-foreground"
                >
                  {cartCount}
                </motion.span>
              )}
            </AnimatePresence>
          </Link>
          <Link
            href="/chatbot"
            className={cn(
              buttonVariants(),
              "gap-2 border border-white/20 bg-white/10 font-semibold text-white shadow-sm transition-colors hover:bg-white/20 active:scale-[0.98]",
              FOCUS_RING
            )}
          >
            <Sparkles className="h-4 w-4 text-[color:var(--secondary)]" aria-hidden="true" />
            Consult AI
          </Link>
          <div className="mx-1 h-5 w-px bg-white/20" aria-hidden="true" />

          {customer ? (
            <div className="flex items-center gap-3">
              <span className="hidden lg:inline max-w-[140px] truncate text-sm font-bold text-white" title={customer.name}>
                {customer.name}
              </span>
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
                  <DropdownMenuItem render={<button type="submit" className="w-full" />}>
                    <LogOut className="size-4" />
                    Log out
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
                  "text-white/90 hover:text-white hover:bg-white/10 font-semibold transition-all duration-200",
                  FOCUS_RING
                )}
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className={cn(
                  buttonVariants(),
                  "bg-[color:var(--secondary)] font-semibold text-secondary-foreground shadow-sm transition-transform hover:bg-[color:var(--secondary)]/90 active:scale-[0.98]",
                  FOCUS_RING
                )}
              >
                Sign Up
              </Link>
            </>
          )}
        </div>

        {/* Mobile bar: cart (always reachable with its badge, not only inside the drawer) + menu
            toggle. Both are 44px touch targets and never shrink. */}
        <div className="xl:hidden flex shrink-0 items-center gap-1 -mr-2.5">
          <Link
            href="/cart"
            aria-label={cartLabel}
            className={cn("relative flex h-11 w-11 items-center justify-center rounded-md text-white transition-colors hover:text-[color:var(--secondary)]", FOCUS_RING)}
            onClick={() => setIsMobileMenuOpen(false)}
          >
            <ShoppingCart className="h-5 w-5" aria-hidden="true" />
            {cartCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--secondary)] px-1 text-[10px] font-bold text-secondary-foreground"
              >
                {cartCount}
              </span>
            )}
          </Link>
          <button
            id="storefront-mobile-menu-toggle"
            type="button"
            aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={isMobileMenuOpen}
            aria-controls="storefront-mobile-menu"
            className={cn("flex h-11 w-11 items-center justify-center rounded-md transition-colors hover:text-[color:var(--secondary)] text-white", FOCUS_RING)}
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          >
            {isMobileMenuOpen ? <X className="h-6 w-6" aria-hidden="true" /> : <Menu className="h-6 w-6" aria-hidden="true" />}
          </button>
        </div>
      </Container>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            id="storefront-mobile-menu"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="xl:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto border-b bg-card shadow-lg"
          >
            <Container className="py-4 flex flex-col gap-4">
              {navLinks.map((link) => (
                <Link
                  key={link.name}
                  href={link.href}
                  className={cn(
                    "rounded-sm border-b border-border/50 py-2.5 text-base font-medium transition-colors",
                    linkActive(link.href) ? "text-primary" : "text-foreground",
                    FOCUS_RING
                  )}
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  {link.name}
                </Link>
              ))}
              <Link
                href="/cart"
                aria-label={cartLabel}
                className={cn("flex items-center justify-between text-base font-medium text-foreground py-2 border-b border-border/50 transition-colors rounded-sm", FOCUS_RING)}
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <span>Protection Plan (Cart)</span>
                {cartCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-[color:var(--secondary)] text-xs font-bold text-secondary-foreground shadow-lg shadow-[color:var(--secondary)]/30"
                  >
                    {cartCount}
                  </span>
                )}
              </Link>
              <div className="flex flex-col gap-2 py-2">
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
                {customer ? (
                  <div className="flex flex-col gap-2 mt-2">
                    <div className="flex items-center gap-3 p-3 bg-muted rounded-xl border border-border">
                      <div
                        aria-hidden="true"
                        className="w-10 h-10 shrink-0 rounded-full bg-[color:var(--secondary)] flex items-center justify-center text-secondary-foreground font-bold"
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
                        className={cn(buttonVariants({ variant: "outline" }), "w-full border-destructive/30 text-destructive hover:bg-destructive/10", FOCUS_RING)}
                      >
                        Log out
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
                        "flex-1 bg-[color:var(--secondary)] hover:bg-[color:var(--secondary)]/90 text-secondary-foreground",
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
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
