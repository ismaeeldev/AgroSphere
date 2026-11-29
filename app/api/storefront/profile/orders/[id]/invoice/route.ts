import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { invoiceResponse } from "@/lib/orders/invoice-response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/orders/[id]/invoice - Module 12.2. The customer can only ever get an
// invoice for an order whose customerId is THEIR session user in THEIR storefront's tenant
// (generateInvoicePdf filters on both; anything else is a 404 indistinguishable from "no such order").
async function handler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  return invoiceResponse(id, { tenantId: resolved.caller.tenantId, customerId: resolved.caller.customer.id });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
