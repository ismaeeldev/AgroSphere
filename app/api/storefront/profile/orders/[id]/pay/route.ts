import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { apiError } from "@/lib/storefront/customer-api";
import { withTenantContext } from "@/lib/auth-db";
import { withErrorHandling } from "@/lib/with-error-handling";
import { getStripe } from "@/lib/stripe/client";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";

// POST /api/storefront/profile/orders/[id]/pay - F-1104. A customer whose card failed (or who closed the Stripe tab) re-opens the SAME Checkout Session from
// their order while it is still open. Ownership is enforced in the query (an order that is not this customer's is a 404). When the session has expired the
// order is being cancelled by the expiry handler and the cart is kept, so the answer tells them to check out again from the cart (never creates a second
// payable session here: the idempotent create-session route stays the only place that does).
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

async function handler(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;
  const { id } = await ctx.params;
  if (!ID_PATTERN.test(id)) return apiError(404, "not_found", "Order not found.");
  const rl = await limit({ prefix: "ratelimit:order-pay", key: customer.id, limit: 20, windowSec: 600, onError: "memory" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Try again shortly.") as NextResponse;

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { status: true, stripeCheckoutSessionId: true } })
  );
  if (!order) return apiError(404, "not_found", "Order not found.");
  if (order.status !== "pending" || !order.stripeCheckoutSessionId) return apiError(409, "not_payable", "This order is not waiting for payment.");

  try {
    const session = await getStripe().checkout.sessions.retrieve(order.stripeCheckoutSessionId);
    if (session.status === "open" && session.url) return NextResponse.json({ url: session.url }, { headers: { "Cache-Control": "no-store" } });
    if (session.status === "complete") return apiError(409, "already_paid", "Your payment was received. The order will update in a moment.");
    return apiError(409, "session_expired", "This payment window has closed. Your cart is saved: check out again from your cart.");
  } catch {
    return apiError(502, "payment_unavailable", "We could not reach the payment provider. Please try again.", true);
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler as never));
