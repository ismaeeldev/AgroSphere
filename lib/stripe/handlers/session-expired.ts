import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { payLog } from "@/lib/payments/log-err";
import { sendCheckoutIncompleteEmail, type CheckoutIncompleteParams } from "@/lib/notifications/checkout-incomplete";

// Module 8 audit M1 — `checkout.session.expired` (registered in lib/stripe/webhook-router.ts).
// An abandoned Checkout Session leaves a `pending` Order; cancel it through 6.5's gate with the
// system initiator. No stock effects: stock is only decremented at payment confirmation, and
// restoreOrderStockOnce is a no-op while stockDecrementedAt is NULL. F-206: a plain "your payment did not complete, nothing was charged,
// your cart is saved" email goes to the customer after commit (best-effort, once: only the cancelling call sends).
//
// Guards (all idempotent under redelivery):
//   - the Session must be the order's CURRENT one (a replay after expiry creates a fresh Session on
//     the same pending order, so the old Session's event must not cancel it);
//   - only a still-`pending` order is touched (paid / already-cancelled orders are left alone);
//   - the row is locked FOR UPDATE, so it serialises against a racing payment confirmation.
export async function handleSessionExpired(event: Stripe.Event): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  const orderId = session.client_reference_id;
  if (!orderId || typeof orderId !== "string") return;

  const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
    SELECT * FROM get_order_tenant_context(${orderId})
  `;
  const tenantId = rows[0]?.tenant_id;
  if (!tenantId) {
    payLog.warn(`[session-expired] ${event.id}: no Order ${orderId} for Session ${session.id} - ignoring.`);
    return;
  }

  const note = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; stripeCheckoutSessionId: string | null }[]>`
      SELECT status::text AS status, "stripeCheckoutSessionId" FROM "Order"
      WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    const order = locked[0];
    if (!order) return "order_not_found";
    if (order.stripeCheckoutSessionId !== session.id) return "superseded_session";
    if (order.status !== "pending") return `kept_${order.status}`;
    const r = await transitionOrderStatus(orderId, "cancelled", { initiator: "system", tenantId }, tx);
    if (!r.success) throw new Error(`expired-session cancel failed for order ${orderId}: ${r.error}`);
    return "cancelled";
  });
  if (note === "cancelled") await notifyIncomplete(tenantId, orderId);
  payLog.info(`[session-expired] ${event.id}: order=${orderId} session=${session.id} -> ${note}`);
}

async function notifyIncomplete(tenantId: string, orderId: string): Promise<void> {
  try {
    const p = await withTenantContext(tenantId, async (tx): Promise<CheckoutIncompleteParams | null> => {
      const o = await tx.order.findFirst({ where: { id: orderId, tenantId }, select: { customer: { select: { email: true, name: true } }, tenant: { select: { name: true, subdomain: true } } } });
      if (!o) return null;
      const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
      const host = root.split(":")[0].toLowerCase();
      const scheme = host === "localhost" || host.endsWith(".localhost") || process.env.NODE_ENV !== "production" ? "http" : "https";
      return { orderId, customerEmail: o.customer.email, customerName: o.customer.name, tenantName: o.tenant.name, cartUrl: `${scheme}://${o.tenant.subdomain}.${root}/cart` };
    });
    if (p) await sendCheckoutIncompleteEmail(p);
  } catch (err) {
    payLog.warn(`[session-expired] incomplete-payment email failed for order ${orderId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
