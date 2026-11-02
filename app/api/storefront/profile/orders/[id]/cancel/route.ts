import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { apiError } from "@/lib/storefront/customer-api";
import { attemptCustomerCancellation } from "@/lib/orders/state-machine";
import { withTenantContext } from "@/lib/auth-db";

// POST /api/storefront/profile/orders/[id]/cancel - Module 10.5. A thin wrapper: ALL cancellation
// logic lives in Module 6.5's attemptCustomerCancellation (ownership is enforced inside it by
// customerId = session user). Outcomes pass through: success | already_processing | refund_failed.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

async function handler(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const { id } = await ctx.params;
  if (!ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");

  const result = await attemptCustomerCancellation(id, customer.id);
  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { status: true, refundedAmount: true } })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");
  return NextResponse.json(
    { success: result.success, error: result.error ?? null, message: result.message ?? null, status: order.status, refundedAmount: Number(order.refundedAmount) },
    { status: result.success || result.error !== "not_found" ? 200 : 404 }
  );
}

export const POST = withCsrfCheck(tenantSubdomainFromRequest, handler as never);
