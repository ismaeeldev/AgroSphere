"use client";

import Link from "next/link";
import { CircleHelp, Lock, Menu, Search, UserRound } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from "@/components/ui/sheet";
import type { NavSection, NavSectionKey } from "@/lib/dashboard-nav";
import { NAV_ICONS, groupNavSections, isNavSectionActive } from "./nav-icons";
import { BundleAttentionBadgeView, bundleAttentionLabel, useBundleAttentionCount } from "@/components/dashboard/bundles/BundleAttentionBadge";
import { LiveEditorNewPill, markLiveEditorSeen } from "./LiveEditorNewPill";
import { OPEN_PALETTE_EVENT, trapTabKey } from "@/components/shell/sidebar-frame";

// Icons come from the shared client-side NAV_ICONS map (nav-icons.ts) — component references can't cross the
// Server->Client boundary as props. Active state uses usePathname(), not a server prop: the topbar that renders this
// lives in the persistent (dashboard) layout, so a server value would go stale on client-side navigation.
//
// The drawer is the mobile (< md) navigation: the desktop sidebar is `hidden` there, so without it a phone had no nav at
// all (6.1 audit). It slides in from the left over a blurred backdrop (transform only; reduced motion removes it), closes
// on route change, Esc, backdrop tap and a left swipe, and mirrors the sidebar: workspace header, search, grouped items
// with the same pill, locked plans, user card and sign out.
export interface DrawerUser {
  name: string;
  email: string;
  role: string;
  initials: string;
}
export interface DrawerLocked {
  key: NavSectionKey;
  label: string;
  href: string;
  planName: string;
}

export function DashboardMobileNav({
  sections,
  brandName = "AgroSphere",
  showSetupGuide = false,
  brandMark,
  planName,
  badges,
  locked = [],
  user,
  signOut,
  liveEditorUserId,
}: {
  sections: NavSection[];
  brandName?: string;
  showSetupGuide?: boolean;
  brandMark?: string;
  planName?: string;
  host?: string;
  badges?: Partial<Record<NavSectionKey, number>>;
  locked?: DrawerLocked[];
  user?: DrawerUser;
  /** Server-rendered <form action=...> sign-out button (server actions cannot be created here). */
  signOut?: ReactNode;
  liveEditorUserId?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? "";
  // Close the drawer on any route change (back/forward, palette, links); Base UI returns focus to the trigger.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }
  const bundleAttention = useBundleAttentionCount(open && sections.some((s) => s.key === "bundles"), pathname);
  const touch = useRef<{ x: number; y: number } | null>(null);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-lg md:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            aria-label="Open navigation menu"
          />
        }
      >
        <Menu className="size-5" strokeWidth={1.75} />
      </SheetTrigger>
      <SheetContent
        side="left"
        onKeyDown={trapTabKey}
        style={{ top: "var(--imp-banner-h, 0px)", height: "calc(100% - var(--imp-banner-h, 0px))" }}
        overlayClassName="bg-foreground/25 backdrop-blur-[3px]"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const s = touch.current;
          touch.current = null;
          const t = e.changedTouches[0];
          if (s && t && t.clientX - s.x < -64 && Math.abs(t.clientY - s.y) < 48) setOpen(false);
        }}
        // Slide + fade with transform/opacity only. `!animate-none` replaces the primitive's keyframe animation; the
        // data-starting/ending-style attributes drive a plain CSS transition that Base UI waits for before unmounting.
        className="sh-drawer w-[19.5rem] max-w-[88vw] gap-0 rounded-r-2xl border-r-0 bg-card p-0 shadow-2xl !animate-none transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:-translate-x-6 data-starting-style:opacity-0 data-ending-style:-translate-x-6 data-ending-style:opacity-0 motion-reduce:transition-none"
      >
        <SheetHeader className="sh-head h-auto shrink-0 flex-row items-center gap-3 p-4 pr-14">
          <span aria-hidden="true" className="sh-tile">
            {brandMark ?? brandName.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <SheetTitle className="sh-name truncate">{brandName}</SheetTitle>
            <div className="sh-sub">
              {planName && <span className="sh-chip">{planName}</span>}
              <span>Workspace</span>
            </div>
          </div>
          <SheetDescription className="sr-only">Dashboard navigation</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-2">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              window.setTimeout(() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT)), 220);
            }}
            className="flex min-h-11 w-full items-center gap-2.5 rounded-xl bg-foreground/[0.05] px-3.5 text-sm text-muted-foreground outline-none ring-1 ring-foreground/10 transition-colors motion-reduce:transition-none hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-4" aria-hidden="true" />
            Search pages
          </button>
        </div>
        <nav aria-label="Dashboard" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-1">
          {groupNavSections(sections).map((group) => (
            <div key={group.label} className="sh-group">
              <p className="sh-glabel">{group.label}</p>
              <div className="flex flex-col gap-px">
                {group.items.map((section) => {
                  const isActive = isNavSectionActive(section.href, pathname);
                  const Icon = NAV_ICONS[section.key];
                  const attention = section.key === "bundles" ? bundleAttention : 0;
                  const count = section.key === "bundles" ? 0 : (badges?.[section.key] ?? 0);
                  const isEditor = section.key === "live-editor" && !!liveEditorUserId;
                  return (
                    <Link
                      key={section.key}
                      href={section.href}
                      onClick={() => {
                        if (isEditor) markLiveEditorSeen(liveEditorUserId);
                        setOpen(false);
                      }}
                      aria-label={isEditor ? undefined : attention > 0 ? bundleAttentionLabel(section.label, attention) : count > 0 ? `${section.label}, ${count} need attention` : section.label}
                      aria-current={isActive ? "page" : undefined}
                      className="sh-item min-h-11"
                    >
                      {isActive && <span aria-hidden="true" className="sh-pill" />}
                      <span className="relative inline-flex shrink-0">
                        {Icon && <Icon className="sh-ico" aria-hidden="true" />}
                        {attention > 0 && <BundleAttentionBadgeView count={attention} />}
                      </span>
                      <span className="sh-label">{section.label}</span>
                      {isEditor && <LiveEditorNewPill userId={liveEditorUserId} active={isActive} />}
                      {count > 0 && " "}
                      {count > 0 && (
                        <span aria-hidden="true" className="sh-badge">
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
          {locked.length > 0 && (
            <div role="group" aria-label="Features on higher plans" className="sh-group mt-2">
              <p className="sh-glabel">On higher plans</p>
              <div className="flex flex-col gap-px">
                {locked.map((l) => {
                  const Icon = NAV_ICONS[l.key];
                  return (
                    <Link key={l.key} href={l.href} onClick={() => setOpen(false)} className="sh-item sh-locked min-h-11">
                      <Icon className="sh-ico" aria-hidden="true" />
                      <span className="sh-label">{l.label}</span>
                      <Lock className="sh-lockico" aria-hidden="true" />
                      <span className="sh-planchip">{l.planName}</span>
                      <span className="sr-only">(locked, needs the {l.planName} plan)</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </nav>
        <div className="sh-foot">
          {showSetupGuide && (
            <Link href="/dashboard/setup" onClick={() => setOpen(false)} className="sh-item min-h-11">
              <CircleHelp className="sh-ico" aria-hidden="true" />
              <span className="sh-label">Setup Guide</span>
            </Link>
          )}
          {user && (
            <>
              <div className="sh-user !cursor-default hover:!bg-transparent">
                <span aria-hidden="true" className="sh-avatar">
                  {user.initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="sh-name block">{user.name}</span>
                  <span className="sh-role">{user.role}</span>
                </span>
              </div>
              <Link href="/dashboard/account" onClick={() => setOpen(false)} className="sh-item min-h-11">
                <UserRound className="sh-ico" aria-hidden="true" />
                <span className="sh-label">Account</span>
              </Link>
              {signOut}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
