import type { Role } from "@prisma/client";

// Module 6.6 — SRS 3.1.1: Finance & Revenue belongs to finance_manager (+ tenant_owner/
// tenant_admin). order_manager, product_manager and content_manager are rejected server-side.
export const FINANCE_ROLES: Role[] = ["finance_manager", "tenant_owner", "tenant_admin"];
export const FINANCE_PATH = "/dashboard/finance";

/** Stripe's own Express dashboard login — payout schedule is managed THERE, not in AgroSphere. */
export const STRIPE_EXPRESS_DASHBOARD_URL = "https://connect.stripe.com/express_login";

/** Module 8 audit B2 — owner-only route that redirects to the tenant's OWN Stripe Express dashboard (per-account login link). */
export const STRIPE_DASHBOARD_LINK_PATH = "/api/dashboard/billing/stripe/dashboard";
