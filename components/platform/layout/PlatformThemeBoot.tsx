"use client";

import { useEffect } from "react";
import { applyDashTheme } from "@/components/dashboard/layout/ThemeSwitch";
import { DASH_THEME_COOKIE, parseDashTheme } from "@/lib/dashboard/theme-pref";

/** Super Admin colour scheme. Reuses the dashboard preference cookie and ThemeSwitch (one mechanism, one cookie). The
 *  pre-paint script in the layout sets the class before first paint; this applies the same preference after mount (so a
 *  client navigation into the console is correct too) and removes `dark` on unmount so other surfaces are never affected. */
export function PlatformThemeBoot() {
  useEffect(() => {
    const m = document.cookie.match(new RegExp(`(?:^|; )${DASH_THEME_COOKIE}=([^;]*)`));
    applyDashTheme(parseDashTheme(m ? decodeURIComponent(m[1]) : null));
    const root = document.documentElement;
    document.body.dataset.surface = "dashboard";
    document.body.dataset.consoleShell = "true";
    return () => {
      root.classList.remove("dark");
      root.removeAttribute("data-dash-theme");
      delete document.body.dataset.surface;
      delete document.body.dataset.consoleShell;
    };
  }, []);
  return null;
}
