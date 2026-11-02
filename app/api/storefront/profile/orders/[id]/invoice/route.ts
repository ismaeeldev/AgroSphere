import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { invoiceResponse } from "@/lib/orders/invoice-response";

// POST /api/storefront/profile/orders/[id]/invoice - Module 12.2. The customer can only ever get an
// invoice for an order whose customerId is THEIR session user in THEIR storefront's tenant
// (generateInvoicePdf filters on both; anything else is a 404 indistinguishable from "no such order").
async function handler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  return invoiceResponse(id, { tenantId: resolved.caller.tenantId, customerId: resolved.caller.customer.id });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler);
