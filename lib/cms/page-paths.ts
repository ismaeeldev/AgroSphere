// Module 17 step 3 (17.3 "Edit mode on the storefront", 17.17 section 4) + 17.10 10.3: the public-path map for the canvas URL. About is served at /our-story
// internally, but the public (and canvas) path is /about. Templated data pages (product-detail, bundle-detail) have no path of their own: without a
// previewed entity the canvas falls back to the matching list page; with one (`?__entity=<type>:<id>` picker) use entityPagePath().
import type { EditModePage } from "./edit-attrs";

export const PAGE_PATHS: Record<EditModePage, string> = {
  home: "/",
  about: "/about",
  products: "/products",
  "case-studies": "/case-studies",
  "nearby-help": "/nearby-help",
  "precision-dose": "/precision-dose",
  bundles: "/bundles",
  diagnose: "/diagnose",
  "product-detail": "/products",
  "bundle-detail": "/bundles",
  // 10.3c/e: account, auth, policy and 404 pages (the canvas loads these public paths; /profile/orders redirects to /profile, 404 loads a path that never exists)
  login: "/login",
  signup: "/signup",
  "forgot-password": "/forgot-password",
  "reset-password": "/reset-password",
  "verify-email": "/verify-email/confirm",
  profile: "/profile",
  "profile-orders": "/profile",
  returns: "/returns",
  "policy-privacy": "/policies/privacy",
  "policy-terms": "/policies/terms",
  "not-found": "/__editor-not-found",
  // 10.3d: payment-adjacent Kind C pages (canvas shows locked placeholders; no payment code runs in edit mode)
  cart: "/cart",
  checkout: "/checkout",
  "checkout-success": "/checkout/success",
};

// 17.13 / 17.11: a custom page (`custom:<id>`) is served at /p/<slug>. The slug is tenant data, so the editor shell registers the tenant's custom pages here when it boots.
const CUSTOM_PATHS = new Map<string, string>();
const CUSTOM_LABELS = new Map<string, string>();
export function setCustomPagePaths(entries: readonly { key: string; path: string; label?: string }[]): void {
  CUSTOM_PATHS.clear();
  CUSTOM_LABELS.clear();
  for (const e of entries) {
    if (/^custom:[a-z0-9]{8,32}$/.test(e.key) && e.path.startsWith("/p/") && /^[a-z0-9-]{1,60}$/.test(e.path.slice(3))) {
      CUSTOM_PATHS.set(e.key, e.path);
      if (e.label) CUSTOM_LABELS.set(e.key, e.label);
    }
  }
}
/** 17.10 10.4: the tenant's custom pages the editor registered (the header / footer link picker lists them). */
export function listCustomPages(): { key: string; path: string; label: string }[] {
  return [...CUSTOM_PATHS.entries()].map(([key, path]) => ({ key, path, label: CUSTOM_LABELS.get(key) ?? path }));
}
export function pagePath(pageKey: EditModePage | string): string {
  return (PAGE_PATHS as Record<string, string>)[pageKey] ?? CUSTOM_PATHS.get(pageKey) ?? "/";
}
