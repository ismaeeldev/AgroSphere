"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { NavSection, NavSectionKey } from "@/lib/dashboard-nav";
import { NAV_ICONS, groupNavSections, isNavSectionActive } from "./nav-icons";
import { BundleAttentionBadgeView, bundleAttentionLabel, useBundleAttentionCount } from "@/components/dashboard/bundles/BundleAttentionBadge";
import { LiveEditorNewPill, markLiveEditorSeen } from "./LiveEditorNewPill";
import { navT } from "@/lib/editor/nav-strings";
import { RailTip, useSlidingPill, writeShellCookie } from "@/components/shell/sidebar-frame";

export const SIDEBAR_GROUPS_COOKIE = "agro_sb_g";
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");

// Client half of DashboardSidebar. Owns: active highlight (usePathname, so it follows client-side navigation), the sliding
// active pill, per-group collapse (remembered in a cookie the server reads, so there is no flash), and the rail tooltips.
// Section FILTERING still happens server-side via getVisibleNavSections(); this renders exactly what it is given.
export function DashboardSidebarNav({
  sections,
  footer,
  badges,
  initialClosed = [],
  liveEditorUserId,
}: {
  sections: NavSection[];
  footer?: ReactNode;
  badges?: Partial<Record<NavSectionKey, number>>;
  initialClosed?: string[];
  /** Present only when the Live Editor entry is shown; keys the per-user "New" pill. */
  liveEditorUserId?: string;
}) {
  const pathname = usePathname() ?? "";
  const bundleAttention = useBundleAttentionCount(sections.some((s) => s.key === "bundles"), pathname);
  const groups = groupNavSections(sections);
  const [closed, setClosed] = useState<string[]>(initialClosed);
  const navRef = useRef<HTMLElement>(null);
  useSlidingPill(navRef, pathname);

  function toggle(id: string) {
    const next = closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id];
    setClosed(next);
    writeShellCookie(SIDEBAR_GROUPS_COOKIE, next.join(","));
  }

  return (
    <nav ref={navRef} aria-label="Dashboard" className="sh-scroll">
      {groups.map((group) => {
        const id = slug(group.label);
        const hasActive = group.items.some((s) => isNavSectionActive(s.href, pathname));
        const collapsible = group.items.length > 1;
        const isClosed = collapsible && closed.includes(id) && !hasActive;
        const bodyId = `sh-g-${id}`;
        return (
          <div key={group.label} className="sh-group">
            <div className="sh-ghead">
              {collapsible ? (
                <button type="button" className="sh-glabel sh-hide-rail-strict" aria-expanded={!isClosed} aria-controls={bodyId} onClick={() => !hasActive && toggle(id)}>
                  <span>{group.label}</span>
                  {!hasActive && <ChevronDown className="sh-gchev size-3" aria-hidden="true" />}
                </button>
              ) : (
                <p className="sh-glabel sh-hide-rail-strict">{group.label}</p>
              )}
              <span aria-hidden="true" className="sh-gdiv sh-rail-only" />
            </div>
            <div id={bodyId} className="sh-gbody" data-closed={isClosed ? "true" : "false"}>
              <div>
                {group.items.map((section) => {
                  const isActive = isNavSectionActive(section.href, pathname);
                  const Icon = NAV_ICONS[section.key];
                  const attention = section.key === "bundles" ? bundleAttention : 0;
                  const count = section.key === "bundles" ? 0 : (badges?.[section.key] ?? 0);
                  const name = attention > 0 ? bundleAttentionLabel(section.label, attention) : count > 0 ? `${section.label}, ${count} need attention` : section.label;
                  const isEditor = section.key === "live-editor" && !!liveEditorUserId;
                  return (
                    <RailTip
                      key={section.key}
                      always={isEditor}
                      label={isEditor ? `${section.label}: ${navT("nav.liveEditor.tooltip")}` : count > 0 ? `${section.label} (${count})` : section.label}
                      render={
                        <Link
                          href={section.href}
                          aria-current={isActive ? "page" : undefined}
                          aria-label={isEditor ? undefined : name}
                          onClick={isEditor ? () => markLiveEditorSeen(liveEditorUserId) : undefined}
                          className="sh-item"
                        />
                      }
                    >
                      {isActive && <span data-pill="" aria-hidden="true" className="sh-pill" />}
                      <span className="relative inline-flex shrink-0">
                        <Icon className="sh-ico" aria-hidden="true" />
                        {attention > 0 && <BundleAttentionBadgeView count={attention} />}
                        {count > 0 && <span aria-hidden="true" className="sh-dot sh-rail-only" />}
                      </span>
                      <span className="sh-label sh-hide-rail">{section.label}</span>
                      {isEditor && <LiveEditorNewPill userId={liveEditorUserId} active={isActive} />}
                      {count > 0 && " "}
                      {count > 0 && (
                        <span aria-hidden="true" className="sh-badge sh-hide-rail">
                          {count > 99 ? "99+" : count}
                        </span>
                      )}
                    </RailTip>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
      {footer}
    </nav>
  );
}
