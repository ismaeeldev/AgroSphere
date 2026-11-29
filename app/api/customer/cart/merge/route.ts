import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { mergeCartOnLogin } from "@/lib/cart/cart";
import { ANONYMOUS_ID_COOKIE_NAME, verifyAnonymousIdCookie } from "@/lib/guest-identity";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { apiError, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 7.5 (SRS 4.1) — the thin route wrapping Module 7.4's mergeCartOnLogin for the LOGIN path.
//
// The login page calls this right after POST /api/customer/login succeeds, AWAITS this response,
// and only then hard-navigates (window.location.href) — so the merged cart already exists when the
// redirect target renders. This handler in turn AWAITS mergeCartOnLogin before responding (the
// function's MUST-AWAIT caller contract); there is no queue/after()/void anywhere in the chain.
//
// Identity: the customer is the session just created by the login route (read back through the
// same tenant-auth.ts session + customer classification the layout uses — it must belong to THIS
// subdomain's tenant), the guest is the signed anonymousId cookie. Neither comes from the body.
// Idempotent: a second call finds no guest cart (the first merge deleted it) and returns merged:false.

async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");

  const customer = await getStorefrontCustomer(tenant.tenantId);
  if (!customer) return apiError(401, "unauthorized", "Please sign in again.");

  const anonymousId = verifyAnonymousIdCookie(req.cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value);
  if (!anonymousId) return NextResponse.json({ merged: false });

  const { merged } = await mergeCartOnLogin(tenant.tenantId, anonymousId, customer.id);
  return NextResponse.json({ merged });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
