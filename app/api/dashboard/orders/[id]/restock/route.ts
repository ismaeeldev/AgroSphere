import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { restockReturnedItems } from "@/lib/orders/restock-returned";
import { withErrorHandling } from "@/lib/with-error-handling";

// F-414: POST { items: [{ orderItemId, quantity }] } - staff return SEALED units of a shipped/delivered order to stock after a
// return or refund. Never automatic (opened agrochemicals must not go back on the shelf); every call is audited.
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/restock");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const items = Array.isArray(body?.items) ? (body.items as { orderItemId?: unknown; quantity?: unknown }[]) : null;
  if (!items) return apiError(400, "validation_error", "Choose the items to return to stock.");
  const requests = items.map((i) => ({ orderItemId: String(i?.orderItemId ?? ""), quantity: typeof i?.quantity === "number" ? i.quantity : Number.NaN }));
  const result = await restockReturnedItems(tenantId, id, requests, { id: actor.id, name: actor.nameSnapshot });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "not_restockable" ? 409 : 400;
    return apiError(status, result.code === "invalid" ? "validation_error" : result.code, result.error);
  }
  return NextResponse.json({ success: true, units: result.units });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
