import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { editOrderAddress } from "@/lib/orders/edit-address";
import { withErrorHandling } from "@/lib/with-error-handling";

// PATCH /api/dashboard/orders/[id]/address { ...shippingAddress } - F-244. Order staff correct the delivery address before the order ships.
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/address");
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!ORDER_ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");
  const body = await req.json().catch(() => null);
  const r = await editOrderAddress(guard.tenantId, id, body, { id: guard.actor.id, nameSnapshot: guard.actor.nameSnapshot });
  if (!r.ok) return apiError(r.code === "not_found" ? 404 : r.code === "validation_error" ? 400 : 409, r.code, r.message);
  return NextResponse.json({ success: true });
}
export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
