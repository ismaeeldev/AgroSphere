// F-415: one "Cancel and refund" action for an ordinary paid order (payment_confirmed / processing).
// Money rule: the ONLY thing that moves money is the shared issueRefund (idempotency token + Stripe-side remaining-amount cap), so a
// double click, a retry or a racing webhook can never refund twice. The order is closed (status refunded, stock back on the shelf
// once) only AFTER Stripe accepted the refund; if Stripe refuses, nothing about the order changes.
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { issueRefund } from "@/lib/payments/issue-refund";
import { logErr } from "@/lib/payments/log-err";
import { enqueueOrderStatusNotification } from "@/lib/orders/notifications";
import { markOrderRefundedFromWebhook } from "@/lib/orders/state-machine";

export const CANCEL_AND_REFUND_STATUSES = ["payment_confirmed", "processing"] as const;

export type CancelAndRefundResult =
  | { success: true; refundId?: string; amount?: number; status: string }
  | { success: false; status: number; error: string; message: string };

export async function cancelAndRefundPaidOrder(params: {
  tenantId: string;
  orderId: string;
  token: string;
  actorUserId: string;
  actorName: string;
  keyVersion?: number;
}): Promise<CancelAndRefundResult> {
  const { tenantId, orderId } = params;
  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id: orderId, tenantId }, select: { status: true, stripePaymentIntentId: true } })
  );
  if (!order) return { success: false, status: 404, error: "not_found", message: "Order not found." };
  if (!(CANCEL_AND_REFUND_STATUSES as readonly string[]).includes(order.status)) {
    return {
      success: false,
      status: 409,
      error: "not_cancellable",
      message: `A ${order.status.replace(/_/g, " ")} order can't be cancelled and refunded in one step. Use Refund instead.`,
    };
  }
  if (!order.stripePaymentIntentId) {
    return { success: false, status: 409, error: "no_payment_intent", message: "This order has no Stripe payment to refund (it was paid off-platform). Cancel it and refund the customer directly." };
  }

  const refund = await issueRefund({
    idempotencyToken: params.token,
    keyVersion: params.keyVersion ?? 0,
    tenantId,
    orderId,
    amount: "full",
    initiatedBy: "staff",
    actorUserId: params.actorUserId,
    actorName: params.actorName,
  });

  try {
    await withTenantContext(tenantId, (tx) =>
      tx.auditLog.create({
        data: {
          actorUserId: params.actorUserId,
          actorNameSnapshot: params.actorName,
          tenantId,
          action: AUDIT_ACTIONS.ORDER_REFUND_INITIATED,
          targetType: "Order",
          targetId: orderId,
          metadata: {
            flow: "cancel_and_refund",
            mode: "full",
            outcome: refund.success ? "requested" : refund.retrySameKey ? "failed_unverified" : "failed",
            ...(refund.success ? { refundId: refund.refundId, amount: refund.amount ?? null } : { error: refund.error ?? "refund_failed", message: refund.message ?? null }),
          },
        },
      })
    );
  } catch (err) {
    logErr(`[cancel-and-refund] order=${orderId}: audit write failed:`, err);
  }

  if (!refund.success && refund.error !== "already_fully_refunded") {
    const status = refund.error === "not_found" ? 404 : refund.error === "no_payment_intent" || refund.error === "not_paid" ? 409 : 502;
    return { success: false, status, error: refund.error ?? "refund_failed", message: refund.message ?? "The refund could not be issued. The order was not changed." };
  }

  // Stripe accepted the refund (or it was already fully refunded): close the order and put the stock back (once; the charge.refunded
  // webhook performs the same transition and is a no-op when this already ran).
  let finalStatus = "refunded";
  try {
    const t = await withTenantContext(tenantId, (tx) => markOrderRefundedFromWebhook(tx, orderId, tenantId));
    finalStatus = t.status ?? "refunded";
    if (t.success && t.changed) await enqueueOrderStatusNotification({ orderId, tenantId, status: "refunded" });
  } catch (err) {
    // The money has gone back; the webhook finishes the status change if this did not.
    logErr(`[cancel-and-refund] order=${orderId}: close-out failed, the charge.refunded webhook will finish it:`, err);
  }
  return { success: true, refundId: refund.refundId, amount: refund.amount, status: finalStatus };
}
