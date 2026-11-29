import { bundleCartAdapter } from "@/lib/bundles/server";
import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { ReorderError, reorderFromOrder } from "@/lib/orders/reorder";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/orders/[id]/reorder - Module 12.2. Ownership is part of the order
// lookup inside reorderFromOrder (id + customerId + tenantId).
async function handler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  if (!ORDER_ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");
  try {
    const r = await reorderFromOrder(id, resolved.caller.customer.id, { tenantId: resolved.caller.tenantId, deps: { bundleCart: bundleCartAdapter } });
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof ReorderError) return apiError(404, "not_found", "Order not found.");
    console.error("[reorder] unexpected failure", err instanceof Error ? err.name : "unknown");
    return apiError(500, "internal_error", "Couldn't reorder - try again.", true);
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
