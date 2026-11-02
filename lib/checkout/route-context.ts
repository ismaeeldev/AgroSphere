import type { NextRequest, NextResponse } from "next/server";
import { getStorefrontCustomer, type StorefrontCustomer } from "@/lib/storefront/customer-session";
import { apiError, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";

// Module 7.6 — who is calling a /api/storefront/checkout/* or /api/storefront/orders/* route.
//
// Tenant: ALWAYS the request's own subdomain (proxy.ts's x-tenant-subdomain, re-resolved through
// Module 3.2's getCachedTenant, active stores only) — never a tenantId from the body.
// Customer: the tenant-auth.ts database session classified by Module 7.1's toStorefrontCustomer —
// a storefront CUSTOMER of THIS tenant (staff / impersonation / other-tenant sessions never count).
// Checkout has no guest path at MVP (SRS 4.3.4), so a missing customer is a 401.

export type CheckoutCaller = { tenantId: string; customer: StorefrontCustomer };

export async function resolveCheckoutCaller(
  req: NextRequest
): Promise<{ ok: true; caller: CheckoutCaller } | { ok: false; response: NextResponse }> {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return { ok: false, response: apiError(400, "store_unavailable", "This store is unavailable right now.") };
  const customer = await getStorefrontCustomer(tenant.tenantId);
  if (!customer) {
    return { ok: false, response: apiError(401, "unauthorized", "Please sign in to continue to checkout.") };
  }
  return { ok: true, caller: { tenantId: tenant.tenantId, customer } };
}
