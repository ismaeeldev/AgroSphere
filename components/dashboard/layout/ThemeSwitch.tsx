"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { writeShellCookie } from "@/components/shell/sidebar-frame";
import { DASH_THEME_COOKIE, parseDashTheme, type DashTheme } from "@/lib/dashboard/theme-pref";

/** Applies a preference to <html>. Only mounted inside the dashboard surface; DashboardSurfaceMarker removes the class on unmount. */
export function applyDashTheme(pref: DashTheme) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.setAttribute("data-dash-theme", pref);
}

// The html attribute is the single source of truth (set by the pre-paint script / applyDashTheme).
const readPref = () => parseDashTheme(document.documentElement.getAttribute("data-dash-theme"));
function subscribePref(cb: () => void) {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-dash-theme"] });
  return () => o.disconnect();
}

const ICON = { light: Sun, dark: Moon, system: Monitor } as const;

export function ThemeSwitch() {
  const pref = useSyncExternalStore(subscribePref, readPref, () => "system" as DashTheme);
  // "system" follows the OS live.
  useEffect(() => {
    if (pref !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyDashTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [pref]);
  const choose = (v: string) => {
    const next = parseDashTheme(v);
    writeShellCookie(DASH_THEME_COOKIE, next);
    applyDashTheme(next);
  };
  const Icon = ICON[pref];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Colour theme: ${pref}`}
        data-testid="theme-switch"
        className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none lg:size-9"
      >
        <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup value={pref} onValueChange={choose}>
          <DropdownMenuRadioItem value="light"><Sun className="size-4" />Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon className="size-4" />Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor className="size-4" />System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
