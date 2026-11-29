import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { withCsrfCheck } from "@/lib/csrf";
import { guardOrdersRoute, apiError, tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { parseTracking } from "@/lib/orders/tracking";
import { withErrorHandling } from "@/lib/with-error-handling";

// SD-319: staff edit the tracking number / carrier of an order (any status; blank clears).
async function handler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/tracking");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const parsed = parseTracking(body);
  if (!parsed.ok) return apiError(400, "validation_error", parsed.message);
  const n = await withTenantContext(tenantId, (tx) => tx.order.updateMany({ where: { id, tenantId }, data: parsed.value }));
  if (n.count === 0) return apiError(404, "not_found", "Order not found.");
  return NextResponse.json(parsed.value);
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
