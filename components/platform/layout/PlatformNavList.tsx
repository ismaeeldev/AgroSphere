"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { RailTip, useSlidingPill } from "@/components/shell/sidebar-frame";
import { PLATFORM_NAV_ITEMS, PLATFORM_NAV_GROUPS, PLATFORM_SETTINGS_CHILDREN, isPlatformNavActive } from "./platform-nav";

// Client so the active item follows client-side navigation (the layout persists across routes) and so the near-black
// active pill can slide between items. Role visibility is unchanged: the audit link is silently absent for platform_staff;
// other owner-only items are shown DISABLED with the reason (the real boundary is always each route's own guard).
export function PlatformNavList({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname() ?? "";
  const navRef = useRef<HTMLElement>(null);
  useSlidingPill(navRef, pathname);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const showChildren = settingsOpen;

  return (
    <nav ref={navRef} aria-label="Platform" className="sh-scroll">
      {PLATFORM_NAV_GROUPS.map((group) => {
        const items = group.hrefs
          .map((href) => PLATFORM_NAV_ITEMS.find((i) => i.href === href))
          .filter((i): i is NonNullable<typeof i> => !!i && !(i.href === "/super-admin/audit" && !isOwner));
        if (items.length === 0) return null;
        return (
          <div key={group.label} className="sh-group">
            <div className="sh-ghead">
              <p className="sh-glabel sh-hide-rail-strict">{group.label}</p>
              <span aria-hidden="true" className="sh-gdiv sh-rail-only" />
            </div>
            <div className="flex flex-col gap-1">
              {items.map((item) => {
                const disabled = item.ownerOnly && !isOwner;
                const isActive = isPlatformNavActive(pathname, item.href);
                const Icon = item.icon;
                const body = (
                  <>
                    {isActive && !disabled && <span data-pill="" aria-hidden="true" className="sh-pill" />}
                    <Icon className="sh-ico" aria-hidden="true" />
                    <span className="sh-label sh-hide-rail">{item.label}</span>
                    {item.ownerOnly && (disabled ? <Lock className="sh-lockico sh-hide-rail size-3.5" aria-hidden="true" /> : <span className="sh-owner sh-hide-rail">Owner</span>)}
                  </>
                );

                if (disabled) {
                  return (
                    <RailTip
                      key={item.href}
                      always
                      label="Restricted to Platform Owner"
                      render={<span role="link" aria-disabled="true" tabIndex={0} aria-label={`${item.label} (restricted to Platform Owner)`} className="sh-item cursor-not-allowed opacity-55" />}
                    >
                      {body}
                    </RailTip>
                  );
                }

                const isSettings = item.href === "/super-admin/settings";
                return (
                  <div key={item.href} className="relative flex flex-col">
                    <RailTip label={item.label} render={<Link href={item.href} aria-current={isActive ? "page" : undefined} className="sh-item" />}>
                      {body}
                    </RailTip>
                    {isSettings && (
                      <>
                        <button
                          type="button"
                          aria-expanded={showChildren}
                          aria-controls="sh-settings-sub"
                          onClick={() => setSettingsOpen((o) => !o)}
                          className="sh-hide-rail-strict sh-subtoggle cursor-pointer"
                          aria-label={showChildren ? "Hide settings sections" : "Show settings sections"}
                        >
                          <ChevronDown className={cn("size-3.5 transition-transform duration-200", !showChildren && "-rotate-90")} aria-hidden="true" />
                        </button>
                        <div className="sh-gbody sh-hide-rail-strict" data-closed={!showChildren ? "true" : "false"}>
                          <div>
                            <ul id="sh-settings-sub" aria-label="Settings sections" className="sh-sublist">
                              {PLATFORM_SETTINGS_CHILDREN.map((c) => {
                                const off = c.ownerOnly && !isOwner;
                                const cur = pathname === c.href;
                                return (
                                  <li key={c.href}>
                                    {off ? (
                                      <span role="link" aria-disabled="true" tabIndex={0} title="Restricted to Platform Owner" className="sh-subitem cursor-not-allowed opacity-55">
                                        {c.label}
                                        <span className="sh-owner">Owner</span>
                                      </span>
                                    ) : (
                                      <Link href={c.href} aria-current={cur ? "page" : undefined} className="sh-subitem cursor-pointer">
                                        {c.label}
                                        {c.ownerOnly && <span className="sh-owner">Owner</span>}
                                      </Link>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
