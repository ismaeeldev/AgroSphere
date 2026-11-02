import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { transitionOrderStatus } from "@/lib/orders/state-machine";

// Module 8 audit M1 — `checkout.session.expired` (registered in lib/stripe/webhook-router.ts).
// An abandoned Checkout Session leaves a `pending` Order; cancel it through 6.5's gate with the
// system initiator. No stock effects: stock is only decremented at payment confirmation, and
// restoreOrderStockOnce is a no-op while stockDecrementedAt is NULL. No customer email: the farmer
// never paid and the cart is untouched, so they can simply check out again.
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
    console.warn(`[session-expired] ${event.id}: no Order ${orderId} for Session ${session.id} - ignoring.`);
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
  console.log(`[session-expired] ${event.id}: order=${orderId} session=${session.id} -> ${note}`);
}
