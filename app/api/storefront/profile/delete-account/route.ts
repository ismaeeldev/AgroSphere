import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { apiError } from "@/lib/storefront/customer-api";
import { deleteCustomerAccount } from "@/lib/profile/delete-account";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";

// POST /api/storefront/profile/delete-account - Module 10.5 (SRS 4.10.2, GDPR Art. 17). Typed
// confirmation must equal the customer's current email EXACTLY. A blocked customer may still erase
// their data (9.4 blocks only new orders). The Session rows are deleted inside the erasure
// transaction; the cookie is expired here and the client hard-navigates to /?account-deleted=1.
async function handler(req: NextRequest) {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const body = await req.json().catch(() => null);
  const result = await deleteCustomerAccount(tenantId, customer.id, body?.confirmation);
  if (!result.ok) {
    if (result.reason === "mismatch") {
      return apiError(400, "confirmation_mismatch", "The email you typed doesn't match your account email exactly.");
    }
    return apiError(404, "not_found", "Account not found.");
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(tenantSessionCookie.name, "", { ...tenantSessionCookie.options, expires: new Date(0), maxAge: 0 });
  return res;
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
