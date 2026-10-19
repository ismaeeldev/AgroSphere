// Paths a suspended tenant's storefront/dashboard must still serve, per SRS 2.2.3 — the
// "tenant_owner pays to recover" flow. Defined now with the CORRECT eventual Module 6 paths so
// that module doesn't need to modify middleware.ts later — it just needs its real routes to
// exist at these already-agreed-upon paths.
//
// `/api/auth/*` is included because /dashboard/login's credentials form submits to a NextAuth
// internal route (Module 3.1) — without this exemption, the login PAGE would render (allowlisted
// by /dashboard/login itself) but the actual sign-in POST would be maintenance-paged, breaking
// the exact recovery flow this list exists to support.
export const SUSPENDED_TENANT_EXEMPT_PATH_PREFIXES = [
  "/dashboard/login",
  "/dashboard/billing",
  "/dashboard/orders", // read-only order-fulfillment views, per SRS 2.2.3 — Module 6 builds the real pages
  "/api/auth",
] as const;

export function isSuspendedTenantExemptPath(pathname: string): boolean {
  return SUSPENDED_TENANT_EXEMPT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
