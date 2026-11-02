import { NextRequest } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { invoiceResponse } from "@/lib/orders/invoice-response";

// POST /api/dashboard/orders/[id]/invoice - Module 12.2. Staff (ORDER_ROLES, same as the order
// detail page) get a short-lived SIGNED url for their own tenant's order. Tenant scoping is applied
// inside generateInvoicePdf (tenantId from the guard, never from the client).
async function postHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  return invoiceResponse(id, { tenantId: guard.tenantId });
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, postHandler);
