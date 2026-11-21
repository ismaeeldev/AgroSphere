"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavGroup } from "./nav-data";

const OPEN_DELAY = 120;
const CLOSE_DELAY = 200;

// Disclosure-pattern dropdown (button[aria-expanded] + panel of links, NOT role="menu"). The panel is absolutely positioned so it
// never pushes content; it stays in the DOM (visibility:hidden when closed, so it is out of the tab order) for a stable aria-controls.
export function NavDropdown({ group, pathname, open, onOpenChange }: { group: NavGroup; pathname: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusFirst = useRef(false);
  const active = group.items.some((i) => pathname === i.href);

  const clear = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const schedule = (next: boolean, ms: number) => { clear(); timer.current = setTimeout(() => onOpenChange(next), ms); };
  useEffect(() => clear, []);

  useEffect(() => {
    if (open && focusFirst.current) {
      focusFirst.current = false;
      // visibility is part of the panel transition, so the first frame can still be hidden (focus() silently fails there).
      // Retry for a few frames until the first link actually holds focus.
      let id = 0;
      let tries = 0;
      const tryFocus = () => {
        const a = wrapRef.current?.querySelector<HTMLAnchorElement>("a");
        a?.focus();
        if (a && document.activeElement !== a && ++tries < 12) id = requestAnimationFrame(tryFocus);
      };
      id = requestAnimationFrame(tryFocus);
      return () => cancelAnimationFrame(id);
    }
  }, [open]);

  const items = () => Array.from(wrapRef.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);

  return (
    <div
      ref={wrapRef}
      className="flex h-full items-center" /* not positioned: the panel anchors to the header container and centres under the bar; h-full keeps the hover area continuous down to it */
      onPointerEnter={(e) => { if (e.pointerType === "mouse") schedule(true, OPEN_DELAY); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") schedule(false, CLOSE_DELAY); }}
      onBlur={(e) => { if (open && !wrapRef.current?.contains(e.relatedTarget as Node | null)) onOpenChange(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); clear(); onOpenChange(false); triggerRef.current?.focus(); return; }
        if (e.target === triggerRef.current) {
          if (e.key === "ArrowDown") { e.preventDefault(); clear(); focusFirst.current = true; if (open) { items()[0]?.focus(); focusFirst.current = false; } else onOpenChange(true); }
          return;
        }
        const list = items();
        const i = list.indexOf(e.target as HTMLAnchorElement);
        if (i < 0) return;
        if (e.key === "ArrowDown") { e.preventDefault(); list[(i + 1) % list.length].focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); if (i === 0) triggerRef.current?.focus(); else list[i - 1].focus(); }
        else if (e.key === "Home") { e.preventDefault(); list[0].focus(); }
        else if (e.key === "End") { e.preventDefault(); list[list.length - 1].focus(); }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-active={active || undefined}
        onClick={() => { clear(); onOpenChange(!open); }}
        className="group inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-[15px] font-medium text-foreground/80 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active]:text-primary-ink aria-expanded:text-foreground motion-reduce:transition-none"
      >
        {group.label}
        <ChevronDown className="size-3.5 transition-transform duration-200 group-aria-expanded:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </button>
      <div
        id={panelId}
        className={cn(
          "absolute inset-x-0 top-[calc(100%-2px)] z-50 mx-auto w-[min(38rem,calc(100vw-2rem))] transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none",
          open ? "visible translate-y-0 opacity-100" : "invisible translate-y-1 opacity-0"
        )}
      >
        <div className="max-h-[calc(100vh-7rem)] overflow-y-auto rounded-3xl border border-border/80 bg-card p-3 shadow-2xl shadow-black/15 ring-1 ring-black/[0.03]">
        <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{group.label}</p>
        <ul aria-label={group.label} className="grid gap-1 sm:grid-cols-2">
          {group.items.map((item) => {
            const Icon = item.icon;
            const current = pathname === item.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  onClick={() => onOpenChange(false)}
                  className="group/item flex min-h-11 items-start gap-3 rounded-2xl p-3 outline-none transition-colors hover:bg-secondary/10 focus-visible:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-secondary/10 motion-reduce:transition-none"
                >
                  <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary/15 text-primary-ink"><Icon className="size-[18px]" aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">{item.label}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{item.description}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        </div>
      </div>
    </div>
  );
}
