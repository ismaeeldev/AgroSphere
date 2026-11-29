"use client";

import { useEffect } from "react";
import { applyDashTheme } from "@/components/dashboard/layout/ThemeSwitch";
import { DASH_THEME_COOKIE, parseDashTheme } from "@/lib/dashboard/theme-pref";

/**
 * Staff auth screens (sign-in, 403, accept-invite) sit outside the dashboard shell, so they apply the visitor's saved
 * `dash-theme` cookie themselves (class `dark` on <html>) and clear it on unmount so it never leaks to other surfaces.
 */
export function AuthThemeMarker() {
  useEffect(() => {
    const m = document.cookie.match(new RegExp(`(?:^|; )${DASH_THEME_COOKIE}=([^;]*)`));
    applyDashTheme(parseDashTheme(m ? decodeURIComponent(m[1]) : null));
    const root = document.documentElement;
    return () => {
      root.classList.remove("dark");
      root.removeAttribute("data-dash-theme");
    };
  }, []);
  return null;
}
