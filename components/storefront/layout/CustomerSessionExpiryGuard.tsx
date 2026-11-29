"use client";

import { useEffect } from "react";
import { toast } from "@/lib/toast";
import { isValidRedirectTarget } from "@/lib/redirect-validation";
import { wrapFetchForSessionExpiry, type SessionExpiryConfig, type SessionExpiryEnv } from "@/lib/session-expiry-fetch";

// Storefront twin of the dashboard SessionExpiryGuard. Mounted only while a customer is signed in: if the session expires
// while a page is open (profile, reorder, cancel, checkout), the next call to a customer-only API answers
// 401 {error: "unauthorized"}; instead of a generic "try again" the user is sent to /login with the page as returnTo
// (validated by the login page again). Guest-capable endpoints (cart, wishlist read, bundles) are not watched.

export const CUSTOMER_SESSION_EXPIRY: SessionExpiryConfig = {
  watchedPrefixes: ["/api/storefront/profile/", "/api/storefront/checkout/", "/api/storefront/orders/"],
  errorCodes: ["unauthorized", "unauthenticated"],
  exemptPages: ["/login", "/signup", "/forgot-password", "/reset-password", "/verify-email"],
  loginUrl: (returnTo) => (isValidRedirectTarget(returnTo) && returnTo !== "/" ? `/login?returnTo=${encodeURIComponent(returnTo)}` : "/login"),
  message: "Your session has expired. Taking you to sign in…",
};

export function wrapFetchForCustomerSessionExpiry(env: SessionExpiryEnv): typeof fetch {
  return wrapFetchForSessionExpiry(env, CUSTOMER_SESSION_EXPIRY);
}

export function CustomerSessionExpiryGuard() {
  useEffect(() => {
    const original = window.fetch;
    window.fetch = wrapFetchForCustomerSessionExpiry({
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
