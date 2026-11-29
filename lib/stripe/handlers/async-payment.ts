import type Stripe from "stripe";
import { withTenantContext } from "@/lib/auth-db";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { enqueueOrderStatusNotification } from "@/lib/orders/notifications";
import { defaultGuardDeps } from "../webhook-guards";
import { handlePaymentConfirmation } from "./payment-confirmation";
import { payLog } from "@/lib/payments/log-err";

// Module 8.3 (audit M8-3 B4) — delayed-notification payment methods.
//   checkout.session.async_payment_succeeded -> same confirmation path as checkout.session.completed
//     (that handler only confirms a settled Session, and is idempotent under redelivery).
//   checkout.session.async_payment_failed    -> the still-pending order moves to `payment_failed`
//     (system initiator, 6.5's gate). No stock was taken while pending, so nothing is restored.
//     Only the order's CURRENT Session may fail it; paid/cancelled orders are left alone.

export const handleAsyncPaymentSucceeded = handlePaymentConfirmation;

export async function handleAsyncPaymentFailed(event: Stripe.Event): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  const orderId = session.client_reference_id;
  if (!orderId || typeof orderId !== "string") return;
  const facts = await defaultGuardDeps.loadOrder(orderId);
  if (!facts) return;
  const note = await withTenantContext(facts.tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; stripeCheckoutSessionId: string | null }[]>`
      SELECT status::text AS status, "stripeCheckoutSessionId" FROM "Order"
      WHERE id = ${orderId} AND "tenantId" = ${facts.tenantId} FOR UPDATE
    `;
    const order = locked[0];
    if (!order) return "order_not_found";
    if (order.stripeCheckoutSessionId !== session.id) return "superseded_session";
    if (order.status !== "pending") return `kept_${order.status}`;
    const r = await transitionOrderStatus(orderId, "payment_failed", { initiator: "system", tenantId: facts.tenantId }, tx);
    if (!r.success) throw new Error(`async-payment-failed transition failed for order ${orderId}: ${r.error}`);
    return "payment_failed";
  });
  // F-2412: the transition ran on the injected tx, so the status notification is not queued for us: queue the customer email after commit.
  if (note === "payment_failed") {
    await enqueueOrderStatusNotification({ orderId, tenantId: facts.tenantId, status: "payment_failed" });
  }
  payLog.info(`[async-payment] ${event.id}: order=${orderId} session=${session.id} -> ${note}`);
}
