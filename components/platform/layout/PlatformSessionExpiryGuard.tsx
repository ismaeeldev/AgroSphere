"use client";

import { useEffect } from "react";
import { toast } from "@/lib/toast";
import { platformLoginUrl } from "@/lib/post-login-redirect";
import { wrapFetchForSessionExpiry, type SessionExpiryConfig, type SessionExpiryEnv } from "@/lib/session-expiry-fetch";

// Platform twin of components/dashboard/layout/SessionExpiryGuard.tsx. When the staff session expires while a console
// page is open, the next client-side API call answers 401 {error: "unauthenticated"} and most screens (audit, billing,
// moderation, support, tenants) would just show an empty or generic error state. This one shared handler tells the user
// and sends them to the platform sign-in with the page they were on as a validated returnTo.
//
// It matches ONLY error === "unauthenticated" on /api/super-admin/* and /api/platform/*: a wrong TOTP or step-up code is
// also a 401-class answer but carries a different error code and must stay inline feedback.

export const PLATFORM_SESSION_EXPIRY: SessionExpiryConfig = {
  watchedPrefixes: ["/api/super-admin/", "/api/platform/"],
  errorCodes: ["unauthenticated"],
  exemptPages: ["/super-admin/login", "/super-admin/accept-invite", "/super-admin/reset-password"],
  loginUrl: (returnTo) => platformLoginUrl(returnTo),
  message: "Your session has expired. Taking you to sign in…",
};

/** Exported for tests: wraps env.fetch with the platform configuration. */
export function wrapFetchForPlatformSessionExpiry(env: SessionExpiryEnv): typeof fetch {
  return wrapFetchForSessionExpiry(env, PLATFORM_SESSION_EXPIRY);
}

export function PlatformSessionExpiryGuard() {
  useEffect(() => {
    const original = window.fetch;
    window.fetch = wrapFetchForPlatformSessionExpiry({
      fetch: original,
      location: {
        origin: window.location.origin,
        get pathname() {
          return window.location.pathname;
        },
        get search() {
          return window.location.search;
        },
        assign: (u: string) => window.location.assign(u),
      },
      notify: (m) => toast.error(m, { id: "session-expired", duration: 6000 }),
      schedule: (fn, ms) => void window.setTimeout(fn, ms),
    });
    return () => {
      window.fetch = original;
    };
  }, []);

  return null;
}
