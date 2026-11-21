import type { NextRequest, NextResponse } from "next/server";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { apiError, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import type { CheckoutCaller } from "@/lib/checkout/route-context";

// Module 10 (R94) - same contract as lib/checkout/route-context.ts's resolveCheckoutCaller (tenant from the
// subdomain only, customer = a storefront customer of THIS tenant, staff / impersonation / foreign sessions
// never count) but with a 401 message that fits non-checkout routes (profile, wishlist). Kept as a sibling
// helper so the Module 7/8 checkout routes keep their exact "continue to checkout" wording.
export const SIGN_IN_REQUIRED_MESSAGE = "Please sign in to continue.";

export async function resolveCustomerCaller(
  req: NextRequest
): Promise<{ ok: true; caller: CheckoutCaller } | { ok: false; response: NextResponse }> {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return { ok: false, response: apiError(400, "store_unavailable", "This store is unavailable right now.") };
  const customer = await getStorefrontCustomer(tenant.tenantId);
  if (!customer) return { ok: false, response: apiError(401, "unauthorized", SIGN_IN_REQUIRED_MESSAGE) };
  return { ok: true, caller: { tenantId: tenant.tenantId, customer } };
}
