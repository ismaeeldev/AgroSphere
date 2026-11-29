import { NextRequest } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, tenantSubdomainFromRequest, ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { invoiceResponse } from "@/lib/orders/invoice-response";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/dashboard/orders/[id]/invoice - Module 12.2. Staff (ORDER_DETAIL_READ_ROLES = order roles + finance_manager, same as the order
// detail page) get a short-lived SIGNED url for their own tenant's order. Tenant scoping is applied
// inside generateInvoicePdf (tenantId from the guard, never from the client).
async function postHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders", ORDER_DETAIL_READ_ROLES);
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const res = await invoiceResponse(id, { tenantId: guard.tenantId });
  if (res.status === 200) {
    await writeTenantAudit(guard.tenantId, { id: guard.actor.id, name: guard.actor.nameSnapshot }, AUDIT_ACTIONS.INVOICE_GENERATED, { type: "Order", id });
  }
  return res;
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));
