"use client";

import * as React from "react";
import { PanelLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// Shared by the Dashboard and Super Admin sidebars (docs/SHELL-DESIGN-SYSTEM.md).
// - Collapsed state lives in a COOKIE (not localStorage) so the server renders the right width on the very first byte:
//   no flash, no layout shift. The cookie is a UI preference only (no security meaning).
// - Below lg the sidebar is always the icon rail; the toggle only matters at lg+.
// - `[` toggles (ignored while typing); any <SidebarToggle/> in the topbar dispatches the same event.
const Ctx = React.createContext(false);
/** True when labels are hidden because the user collapsed the sidebar (tooltips must then show on lg+ too). */
export const useSidebarCollapsed = () => React.useContext(Ctx);

export const SIDEBAR_TOGGLE_EVENT = "shell:sidebar-toggle";
export const OPEN_PALETTE_EVENT = "shell:open-palette";

export function writeShellCookie(name: string, value: string) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    /* cookies blocked: the preference simply does not persist */
  }
}

export function SidebarFrame({
  cookieName,
  initialCollapsed,
  variant,
  label,
  children,
}: {
  cookieName: string;
  initialCollapsed: boolean;
  variant: "tenant" | "console";
  label: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = React.useState(initialCollapsed);

  // The shell lives in a persistent layout, so its count badges and the bell would stay stale across client navigations.
  // When the tab becomes visible again after 90s+ away, re-render the server tree once (the counts are shared per request).
  React.useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 90_000) {
        hiddenAt = 0;
        router.refresh();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [router]);
  const ref = React.useRef(initialCollapsed);
  const toggle = React.useCallback(() => {
    const next = !ref.current;
    ref.current = next;
    setCollapsed(next);
    writeShellCookie(cookieName, next ? "1" : "0");
  }, [cookieName]);

  React.useEffect(() => {
    const onToggle = () => toggle();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener(SIDEBAR_TOGGLE_EVENT, onToggle);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(SIDEBAR_TOGGLE_EVENT, onToggle);
      window.removeEventListener("keydown", onKey);
    };
  }, [toggle]);

  return (
    <Ctx.Provider value={collapsed}>
      <aside
        id="app-sidebar"
        aria-label={label}
        data-collapsed={collapsed ? "true" : "false"}
        className={cn("sh sticky top-0", variant === "tenant" ? "sh-t" : "sh-s")}
      >
        {children}
      </aside>
    </Ctx.Provider>
  );
}

/** Topbar button (lg+ only). */
export function SidebarToggle({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label="Toggle sidebar"
            aria-controls="app-sidebar"
            onClick={() => window.dispatchEvent(new Event(SIDEBAR_TOGGLE_EVENT))}
            className={cn(
              "hidden size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none lg:inline-flex",
              className,
            )}
          />
        }
      >
        <PanelLeft className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="bottom">Toggle sidebar <kbd className="ms-1 rounded border border-background/30 px-1 font-mono text-[10px]">[</kbd></TooltipContent>
    </Tooltip>
  );
}

/** Tooltip for a sidebar control: shown whenever labels are hidden (collapsed at lg+, or the always-rail range below lg). */
export function RailTip({ label, render, children, side = "right", always = false }: { label: React.ReactNode; render: React.ReactElement; children: React.ReactNode; side?: "right" | "top"; always?: boolean }) {
  const collapsed = useSidebarCollapsed();
  return (
    <Tooltip>
      <TooltipTrigger render={render}>{children}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={10} className={collapsed || always ? undefined : "lg:hidden"}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Slides the active pill from the previously active item to the new one (FLIP, transform only). Reduced-motion safe. */
export function useSlidingPill(ref: React.RefObject<HTMLElement | null>, key: string) {
  const prev = React.useRef<number | null>(null);
  React.useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const pill = root.querySelector<HTMLElement>("[data-pill]");
    if (!pill) {
      prev.current = null;
      return;
    }
    const top = pill.getBoundingClientRect().top;
    const from = prev.current;
    prev.current = top;
    if (from === null || Math.abs(from - top) < 1) return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    pill.style.transition = "none";
    pill.style.transform = `translateY(${from - top}px)`;
    void pill.getBoundingClientRect();
    pill.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)";
    pill.style.transform = "";
  }, [ref, key]);
}

/** Keeps Tab / Shift+Tab inside a mobile drawer (the dialog primitive's focus guards let focus leak to the page behind it). */
export function trapTabKey(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((el) => el.getClientRects().length > 0);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !e.currentTarget.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !e.currentTarget.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}
