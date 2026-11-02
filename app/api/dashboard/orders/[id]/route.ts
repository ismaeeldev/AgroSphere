import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { getValidNextStatuses, derivePaymentStatus } from "@/lib/orders/transitions";
import { canModifyOrderNote } from "@/lib/orders/notes";
import { requirePlan } from "@/lib/guards/require-plan";
import { STAFF_REFUNDABLE_STATUSES } from "@/lib/payments/issue-refund";

// GET — /dashboard/orders/[id] detail. validNextStatuses comes from the SAME transition table the
// gate enforces (getValidNextStatuses), so the UI can only ever render legal next steps.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { tenantId, actor } = guard;
  const { id } = await params;

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({
      where: { id, tenantId },
      include: {
        customer: { select: { id: true, name: true, email: true } },
        items: {
          orderBy: { id: "asc" },
          include: { product: { select: { images: true, requiresApplicatorCredential: true } } },
        },
        notes: { orderBy: { createdAt: "desc" } },
      },
    })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");

  // Module 8.5: who sees "Issue Refund". Owner/admin always; finance_manager only on Standard+
  // (mirrors the refund route's own check). The route re-checks - this only picks the button.
  const isOwnerOrAdmin = actor.roles.includes("tenant_owner") || actor.roles.includes("tenant_admin");
  const roleMayRefund =
    isOwnerOrAdmin || (actor.roles.includes("finance_manager") && (await requirePlan(tenantId, "standard")));
  const refundedAmount = Number(order.refundedAmount);
  const refundableRemaining = Math.max(0, Math.round((Number(order.total) - refundedAmount) * 100) / 100);
  const canRefund =
    roleMayRefund &&
    order.stripePaymentIntentId !== null &&
    (STAFF_REFUNDABLE_STATUSES as readonly string[]).includes(order.status) &&
    refundableRemaining > 0;

  return NextResponse.json({
    order: {
      id: order.id,
      status: order.status,
      cancelledBy: order.cancelledBy,
      createdAt: order.createdAt.toISOString(),
      subtotal: Number(order.subtotal),
      tax: Number(order.tax),
      total: Number(order.total),
      refundedAmount,
      refundableRemaining,
      canRefund,
      currency: order.currency,
      shippingAddress: order.shippingAddress,
      applicatorCredentialRef: order.applicatorCredentialRef,
      requiresApplicatorCredential: order.items.some((i) => i.product.requiresApplicatorCredential),
      paymentStatus: derivePaymentStatus(order.status, order.stripePaymentIntentId, order.cancelledBy),
      // Drives which oversold resolution is offered: "Refund & Cancel" needs a Stripe payment to
      // refund; without one, "Cancel — No Refund Needed" is offered instead (the server gate
      // enforces the same split — this flag only picks the right button).
      hasStripePayment: order.stripePaymentIntentId !== null,
      // Module 8 placeholder flag: a pending order with no PaymentIntent is waiting on a Stripe
      // payment link that cannot be generated until Module 8 exists.
      paymentLinkPending: order.status === "pending" && !order.stripePaymentIntentId,
      customer: order.customer,
      items: order.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        name: i.name,
        price: Number(i.price),
        quantity: i.quantity,
        image: i.product.images[0] ?? null,
      })),
      notes: order.notes.map((n) => ({
        id: n.id,
        body: n.body,
        authorNameSnapshot: n.authorNameSnapshot,
        createdAt: n.createdAt.toISOString(),
        editedAt: n.editedAt?.toISOString() ?? null,
        canModify: canModifyOrderNote(actor, n),
      })),
    },
    validNextStatuses: getValidNextStatuses(order.status, "staff"),
  });
}
