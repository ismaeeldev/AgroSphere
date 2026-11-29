"use client";

import { useEffect } from "react";
import { toast } from "@/lib/toast";
import { returnToWithSearch } from "@/lib/dashboard-login-redirect";

// When a session expires while a dashboard page is open, the next client-side API call comes back
// 401 {error: "unauthenticated"} and most screens would just show an empty or generic error state,
// leaving the user stuck. This one shared handler (instead of patching every component) tells them
// what happened and sends them to sign-in, returning to the same page afterwards.
//
// It matches ONLY error === "unauthenticated". Other 401s are normal feedback, not expiry: a wrong
// current password answers 401 {error: "invalid_credentials"} and must stay a form error.
export function SessionExpiryGuard() {
  useEffect(() => {
    const original = window.fetch;
    let handled = false;

    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const res = await original(...args);
      if (res.status !== 401 || handled) return res;

      const input = args[0];
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const path = (() => {
        try {
          return new URL(url, window.location.origin).pathname;
        } catch {
          return "";
        }
      })();
      if (!path.startsWith("/api/dashboard/") || window.location.pathname.startsWith("/dashboard/login")) return res;

      try {
        const body = await res.clone().json();
        if (body?.error !== "unauthenticated") return res;
      } catch {
        return res;
      }

      handled = true;
      toast.error("Your session has expired. Taking you to sign in…", { id: "session-expired", duration: 6000 });
      const here = window.location.pathname;
      const returnTo = here.startsWith("/dashboard/") && here.length > 11 ? `?returnTo=${encodeURIComponent(returnToWithSearch(here, window.location.search))}` : "";
      window.setTimeout(() => {
        window.location.href = `/dashboard/login${returnTo}`;
      }, 1800);
      return res;
    };

    return () => {
      window.fetch = original;
    };
  }, []);

  return null;
}
