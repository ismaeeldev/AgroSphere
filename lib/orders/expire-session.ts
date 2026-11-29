import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { logErr } from "@/lib/payments/log-err";

/**
 * A-014: cancelling an order that was never paid must also retire its still-open Stripe Checkout Session, otherwise the customer (or a second
 * browser tab) can still pay a cancelled order for up to 24 h. The late-payment path (payment-confirmation.ts) would refund it, but Stripe keeps
 * its processing fee on a refund and the company would bear it for an order that never existed.
 *
 * Call AFTER the cancellation committed (never inside a database transaction: external call). Best effort and idempotent: a Session that is already
 * complete / expired / unknown just returns "error" (the late-payment auto-refund remains the safety net) and never throws.
 */
export async function expireOpenCheckoutSession(tenantId: string, orderId: string): Promise<"expired" | "none" | "error"> {
  try {
    const o = await withTenantContext(tenantId, (tx) =>
      tx.order.findFirst({ where: { id: orderId, tenantId }, select: { status: true, stripeCheckoutSessionId: true, stripePaymentIntentId: true } })
    );
    // Only a cancelled order with a Session and NO payment on file (a paid order's Session is complete and is handled by the refund flows).
    if (!o || o.status !== "cancelled" || !o.stripeCheckoutSessionId || o.stripePaymentIntentId) return "none";
    await getStripe().checkout.sessions.expire(o.stripeCheckoutSessionId);
    return "expired";
  } catch (err) {
    logErr(`[expire-session] order ${orderId}: could not expire the Checkout Session (the late-payment refund still protects the customer):`, err);
    return "error";
  }
}
