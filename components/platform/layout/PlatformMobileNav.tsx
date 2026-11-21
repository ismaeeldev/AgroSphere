"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Leaf, Lock, Menu, Search, ShieldCheck, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from "@/components/ui/sheet";
import { OPEN_PALETTE_EVENT, trapTabKey } from "@/components/shell/sidebar-frame";
import { PLATFORM_NAV_GROUPS, PLATFORM_NAV_ITEMS, PLATFORM_SETTINGS_CHILDREN, isPlatformNavActive } from "./platform-nav";

// The 5.1 spec asks for "a hamburger-triggered overlay drawer below md:". The sidebar is `hidden md:flex`, so below md there
// would be NO navigation on a phone. Same shell language as the Dashboard drawer, in the console register: light-only,
// blueprint grid, near-black active pill, environment pill, role + MFA state. Slides over a blurred backdrop (transform and
// opacity only), closes on route change, Esc, backdrop tap and a left swipe. The active item comes from usePathname()
// (the topbar lives in a persistent layout). Owner-only items stay disabled with the reason in text. Visibility unchanged.
export function PlatformMobileNav({
  isOwner,
  env,
  user,
  signOut,
}: {
  isOwner: boolean;
  env?: { label: string; tone: string };
  user?: { name: string; email: string; initials: string; mfa: boolean };
  signOut?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? "";
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  const touch = useRef<{ x: number; y: number } | null>(null);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={<Button variant="ghost" size="icon" className="size-11 rounded-lg md:hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label="Open navigation menu" />}
      >
        <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
      </SheetTrigger>
      <SheetContent
        side="left"
        onKeyDown={trapTabKey}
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
        className="sh-drawer sh-s w-[19.5rem] max-w-[88vw] gap-0 rounded-r-2xl border-r-0 bg-background p-0 shadow-2xl !animate-none transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:-translate-x-6 data-starting-style:opacity-0 data-ending-style:-translate-x-6 data-ending-style:opacity-0 motion-reduce:transition-none"
      >
        <SheetHeader className="sh-head h-auto shrink-0 flex-row items-center gap-3 p-4 pr-14">
          <span aria-hidden="true" className="sh-tile">
            <Leaf className="size-[18px]" strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <SheetTitle className="sh-name">AgroSphere</SheetTitle>
            <div className="sh-sub font-mono text-[0.625rem] uppercase tracking-[0.14em]">Platform console</div>
          </div>
          <SheetDescription className="sr-only">Platform administration navigation</SheetDescription>
        </SheetHeader>
        <div className="flex items-center gap-2 px-4 pb-3">
          {env && (
            <span className="sh-env" data-tone={env.tone}>
              <i aria-hidden="true" />
              <span>{env.label}</span>
              <span className="sr-only">environment</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              window.setTimeout(() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT)), 220);
            }}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-foreground/[0.05] px-3 text-sm text-muted-foreground outline-none ring-1 ring-foreground/10 transition-colors motion-reduce:transition-none hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search className="size-4" aria-hidden="true" />
            Search
          </button>
        </div>
        <nav aria-label="Platform" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-3 pb-3">
          {PLATFORM_NAV_GROUPS.map((group) => {
            const items = group.hrefs
              .map((h) => PLATFORM_NAV_ITEMS.find((i) => i.href === h))
              .filter((i): i is NonNullable<typeof i> => !!i && !(i.href === "/super-admin/audit" && !isOwner));
            if (items.length === 0) return null;
            return (
              <div key={group.label} className="sh-group">
                <p className="sh-glabel">{group.label}</p>
                <div className="flex flex-col gap-px">
                  {items.map((item) => {
                    const disabled = item.ownerOnly && !isOwner;
                    const active = isPlatformNavActive(pathname, item.href);
                    const Icon = item.icon;
                    const inner = (
                      <>
                        {active && !disabled && <span aria-hidden="true" className="sh-pill" />}
                        <Icon className="sh-ico" aria-hidden="true" />
                        <span className="sh-label">{item.label}</span>
                        {item.ownerOnly &&
                          (disabled ? (
                            <>
                              <Lock className="sh-lockico" aria-hidden="true" />
                              <span className="sh-owner">Owner only</span>
                            </>
                          ) : (
                            <span className="sh-owner">Owner</span>
                          ))}
                      </>
                    );
                    return (
                      <div key={item.href} className="flex flex-col">
                        {disabled ? (
                          <span role="link" aria-disabled="true" tabIndex={0} className="sh-item min-h-11 cursor-not-allowed opacity-60">
                            {inner}
                          </span>
                        ) : (
                          <Link href={item.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined} className="sh-item min-h-11">
                            {inner}
                          </Link>
                        )}
                        {item.href === "/super-admin/settings" && (
                          <ul className="sh-sublist" aria-label="Settings sections">
                            {PLATFORM_SETTINGS_CHILDREN.map((c) => {
                              const off = c.ownerOnly && !isOwner;
                              const cur = pathname === c.href;
                              return (
                                <li key={c.href}>
                                  {off ? (
                                    <span role="link" aria-disabled="true" tabIndex={0} className="sh-subitem min-h-11 cursor-not-allowed opacity-60">
                                      {c.label}
                                      <span className="sh-owner">Owner only</span>
                                    </span>
                                  ) : (
                                    <Link href={c.href} onClick={() => setOpen(false)} aria-current={cur ? "page" : undefined} className="sh-subitem min-h-11">
                                      {c.label}
                                    </Link>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        {user && (
          <div className="sh-foot">
            <div className="sh-user !cursor-default hover:!bg-transparent">
              <span aria-hidden="true" className="sh-avatar">
                {user.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="sh-name block">{user.name}</span>
                <span className="sh-role">
                  <span className="sh-owner">{isOwner ? "Owner" : "Staff"}</span>
                  <span aria-hidden="true">·</span>
                  {user.mfa ? <ShieldCheck className="size-3 text-success-ink" aria-hidden="true" /> : <ShieldAlert className="size-3" aria-hidden="true" />}
                  <span>{user.mfa ? "MFA on" : "MFA off"}</span>
                </span>
              </span>
            </div>
            {signOut}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
