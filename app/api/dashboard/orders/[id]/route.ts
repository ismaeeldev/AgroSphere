import { maskShippingAddressForFinance } from "@/lib/orders/mask-address";
import { balanceDue } from "@/lib/orders/off-platform-payment";
import { NextRequest, NextResponse } from "next/server";
import { formatCreditNoteNumber } from "@/lib/orders/credit-note-number";
import { RESTOCKABLE_ORDER_STATUSES } from "@/lib/orders/restock-plan";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError, ORDER_DETAIL_READ_ROLES, ORDER_ROLES } from "@/lib/orders/route-guard";
import { getValidNextStatuses, derivePaymentStatus } from "@/lib/orders/transitions";
import { canModifyOrderNote } from "@/lib/orders/notes";
import { requirePlan } from "@/lib/guards/require-plan";
import { STAFF_REFUNDABLE_STATUSES } from "@/lib/payments/issue-refund";
import { withErrorHandling } from "@/lib/with-error-handling";
import { fromMinor, refundableMinor } from "@/lib/orders/money";

// GET — /dashboard/orders/[id] detail. validNextStatuses comes from the SAME transition table the
// gate enforces (getValidNextStatuses), so the UI can only ever render legal next steps.
async function GETImpl(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders", ORDER_DETAIL_READ_ROLES);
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
        creditNotes: { orderBy: { number: "asc" } },
      },
    })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");

  // Module 8.5: who sees "Issue Refund". Owner/admin always; finance_manager only on Standard+
  // (mirrors the refund route's own check). The route re-checks - this only picks the button.
  // A finance_manager (no orders role) gets a read-only view: no internal notes, no status transitions.
  const financeOnly = !actor.roles.some((r) => ORDER_ROLES.includes(r));
  const isOwnerOrAdmin = actor.roles.includes("tenant_owner") || actor.roles.includes("tenant_admin");
  const roleMayRefund =
    isOwnerOrAdmin || (actor.roles.includes("finance_manager") && (await requirePlan(tenantId, "standard")));
  const refundedAmount = Number(order.refundedAmount);
  const refundableRemaining = fromMinor(refundableMinor(Number(order.total), refundedAmount, order.currency), order.currency);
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
      cancelReason: order.cancelReason,
      createdAt: order.createdAt.toISOString(),
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      tax: Number(order.tax),
      total: Number(order.total),
      refundedAmount,
      stripeFee: Number(order.applicationFeeAmount),
      stripeFeeFinal: order.feeReconciledAt !== null,
      refundableRemaining,
      canRefund,
      // F-414: staff may return sealed units of shipped/delivered goods to stock (never automatic; not for orders restored automatically).
      canRestock:
        !financeOnly &&
        (RESTOCKABLE_ORDER_STATUSES as readonly string[]).includes(order.status) &&
        order.stockDecrementedAt !== null &&
        order.stockRestoredAt === null &&
        order.items.some((i) => i.restockedQuantity < i.quantity),
      currency: order.currency,
      trackingNumber: order.trackingNumber,
      trackingCarrier: order.trackingCarrier,
      shippingAddress: financeOnly ? maskShippingAddressForFinance(order.shippingAddress) : order.shippingAddress, // F-412
      applicatorCredentialRef: order.applicatorCredentialRef,
      applicatorLicenceIssuer: order.applicatorLicenceIssuer,
      applicatorLicenceExpiry: order.applicatorLicenceExpiry ? order.applicatorLicenceExpiry.toISOString().slice(0, 10) : null,
      offPlatformReceived: order.offPlatformReceived === null ? null : Number(order.offPlatformReceived),
      balanceDue: balanceDue(order.total, order.offPlatformReceived),
      credentialVerifiedAt: order.credentialVerifiedAt ? order.credentialVerifiedAt.toISOString() : null,
      credentialVerifiedByName: order.credentialVerifiedByName,
      requiresApplicatorCredential: order.items.some((i) => i.product.requiresApplicatorCredential),
      paymentStatus: derivePaymentStatus(order.status, order.stripePaymentIntentId, order.cancelledBy, order.total, order.stockDecrementedAt !== null),
      // Drives which oversold resolution is offered: "Refund & Cancel" needs a Stripe payment to
      // refund; without one, "Cancel — No Refund Needed" is offered instead (the server gate
      // enforces the same split — this flag only picks the right button).
      hasStripePayment: order.stripePaymentIntentId !== null,
      // Module 8 placeholder flag: a pending order with no PaymentIntent is waiting on a Stripe
      // payment link that cannot be generated until Module 8 exists.
      paymentLinkPending: order.status === "pending" && !order.stripePaymentIntentId,
      financeOnly,
      roleMayRefund,
      customer: order.customer,
      items: order.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        name: i.name,
        price: Number(i.price),
        quantity: i.quantity,
        restockedQuantity: i.restockedQuantity,
        bundleId: i.bundleId,
        bundleName: i.bundleName,
        bundleQuantity: i.bundleQuantity,
        bundleUnitPrice: i.bundleUnitPrice == null ? null : Number(i.bundleUnitPrice),
        image: i.product.images[0] ?? null,
      })),
      // F-1052: one numbered credit note per confirmed refund (never negative, adds up to the refunded amount).
      creditNotes: order.creditNotes.map((c) => ({ number: formatCreditNoteNumber(c.number), amount: Number(c.amount), createdAt: c.createdAt.toISOString() })),
      notes: (financeOnly ? [] : order.notes).map((n) => ({
        id: n.id,
        body: n.body,
        authorNameSnapshot: n.authorNameSnapshot,
        createdAt: n.createdAt.toISOString(),
        editedAt: n.editedAt?.toISOString() ?? null,
        canModify: canModifyOrderNote(actor, n),
      })),
    },
    validNextStatuses: financeOnly ? [] : getValidNextStatuses(order.status, "staff"),
  });
}

export const GET = withErrorHandling(GETImpl);
