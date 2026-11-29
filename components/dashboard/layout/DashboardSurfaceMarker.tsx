"use client";

import { useEffect } from "react";
import { applyDashTheme } from "./ThemeSwitch";
import { DASH_THEME_COOKIE, parseDashTheme } from "@/lib/dashboard/theme-pref";

/**
 * Marks <body data-surface="dashboard"> while the tenant Dashboard shell is mounted. Dialogs, sheets, menus, popovers,
 * tooltips and selects render in portals outside the layout tree, so the dashboard overlay styles in globals.css key
 * off this attribute; storefront, marketing and Super Admin never set it and stay unchanged.
 * It also owns the dashboard-only colour scheme: class `dark` on <html> (so portals inherit it) is applied from the
 * dash-theme cookie on mount and removed on unmount, so leaving the dashboard never leaks dark mode to other surfaces.
 */
export function DashboardSurfaceMarker() {
  useEffect(() => {
    const prev = document.body.getAttribute("data-surface");
    document.body.setAttribute("data-surface", "dashboard");
    const m = document.cookie.match(new RegExp(`(?:^|; )${DASH_THEME_COOKIE}=([^;]*)`));
    applyDashTheme(parseDashTheme(m ? decodeURIComponent(m[1]) : null));
    const root = document.documentElement;
    return () => {
      root.classList.remove("dark");
      root.removeAttribute("data-dash-theme");
      if (prev === null) document.body.removeAttribute("data-surface");
      else document.body.setAttribute("data-surface", prev);
    };
  }, []);
  return null;
}
