import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { attemptCustomerCancellation } from "@/lib/orders/state-machine";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { saveCancelReason } from "@/lib/orders/save-cancel-reason";
import { parseCancelReason } from "@/lib/orders/cancel-reasons";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/storefront/profile/orders/[id]/cancel - Module 10.5. A thin wrapper: ALL cancellation
// logic lives in Module 6.5's attemptCustomerCancellation (ownership is enforced inside it by
// customerId = session user). Outcomes pass through: success | already_processing | refund_failed.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

async function handler(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const { id } = await ctx.params;
  if (!ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");

  // F-245: the store may switch off self-cancel after payment (the refund costs the tenant the Stripe fee). Unpaid (pending) orders can always be cancelled.
  const gate = await withTenantContext(tenantId, async (tx) => ({
    order: await tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { status: true } }),
  }));
  if (gate.order && gate.order.status !== "pending") {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { customerCancelAfterPayment: true } });
    if (t && t.customerCancelAfterPayment === false) {
      return NextResponse.json({ success: false, error: "cancel_disabled", message: "This store does not allow cancelling a paid order online. Please contact the store or request a return.", status: gate.order.status, refundedAmount: 0 }, { status: 409 });
    }
  }

  const reason = parseCancelReason((await req.json().catch(() => null))?.reason);
  const result = await attemptCustomerCancellation(id, customer.id);
  if (result.success && reason) {
    await saveCancelReason(tenantId, id, customer.id, reason).catch(() => undefined);
  }
  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { status: true, refundedAmount: true } })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");
  return NextResponse.json(
    { success: result.success, error: result.error ?? null, message: result.message ?? null, status: order.status, refundedAmount: Number(order.refundedAmount) },
    { status: result.success || result.error !== "not_found" ? 200 : 404 }
  );
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler as never));
