import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { deleteCustomerAccount } from "@/lib/profile/delete-account";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/delete-account - Module 10.5 (SRS 4.10.2, GDPR Art. 17). Typed
// confirmation must equal the customer's current email EXACTLY. A blocked customer may still erase
// their data (9.4 blocks only new orders). The Session rows are deleted inside the erasure
// transaction; the cookie is expired here and the client hard-navigates to /?account-deleted=1.
async function handler(req: NextRequest) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const body = await req.json().catch(() => null);
  const result = await deleteCustomerAccount(tenantId, customer.id, body?.confirmation);
  if (!result.ok) {
    if (result.reason === "mismatch") {
      return apiError(400, "confirmation_mismatch", "The email you typed doesn't match your account email exactly.");
    }
    if (result.reason === "open_orders") {
      return apiError(409, "open_orders", "You have orders that are paid but not yet delivered, or an open return. We need your delivery details to finish them, so your account cannot be erased yet. Once they are delivered or closed you can delete your account, or contact the store for help.", false);
    }
    return apiError(404, "not_found", "Account not found.");
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(tenantSessionCookie.name, "", { ...tenantSessionCookie.options, expires: new Date(0), maxAge: 0 });
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
