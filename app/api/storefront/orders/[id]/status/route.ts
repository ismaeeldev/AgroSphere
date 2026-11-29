import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { apiError } from "@/lib/storefront/customer-api";
import { resolveCheckoutCaller } from "@/lib/checkout/route-context";
import { withErrorHandling } from "@/lib/with-error-handling";
import { reconcileOrderOnReturn } from "@/lib/checkout/reconcile-on-return";

// GET /api/storefront/orders/[id]/status — Module 7.6, polled by /checkout/success.
//
// OWNERSHIP: the order is looked up by (id, tenantId of THIS subdomain, customerId of THIS session)
// in ONE query, so an order belonging to anyone else — another customer of this store, or any order
// on another tenant (RLS hides it as well) — is indistinguishable from an order id that never
// existed: both are 404 `not_found`. Never 403: a 403 would confirm the guessed/incremented id is a
// real order. This matters because a GET has no CSRF protection by nature.
//
// Status moves pending -> payment_confirmed (or _oversold) when the Module 8.3/8.4 payment webhook
// lands; until then it returns `pending` and the success page's bounded poll settles on its
// "we'll email you once it's confirmed" fallback.

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

async function GETImpl(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const resolved = await resolveCheckoutCaller(req);
  if (!resolved.ok) return resolved.response;
  const { tenantId, customer } = resolved.caller;

  const { id } = await ctx.params;
  const notFound = () => apiError(404, "not_found", "Order not found.");
  if (!ID_PATTERN.test(id)) return notFound();

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { id: true, status: true, stripeCheckoutSessionId: true } })
  );
  if (!order) return notFound();

  // F-207: webhook late or Inngest down -> ask Stripe once (throttled) and confirm through the same idempotent handler.
  if (order.status === "pending" && order.stripeCheckoutSessionId) {
    const [{ getStripe }, pc] = await Promise.all([import("@/lib/stripe/client"), import("@/lib/stripe/handlers/payment-confirmation")]);
    const ran = await reconcileOrderOnReturn(order, { retrieveSession: (sid) => getStripe().checkout.sessions.retrieve(sid), confirmPayment: pc.handlePaymentConfirmation });
    if (ran) {
      const fresh = await withTenantContext(tenantId, (tx) => tx.order.findFirst({ where: { id, tenantId, customerId: customer.id }, select: { id: true, status: true } }));
      if (fresh) return NextResponse.json({ orderId: fresh.id, status: fresh.status }, { headers: { "Cache-Control": "no-store" } });
    }
  }

  return NextResponse.json({ orderId: order.id, status: order.status }, { headers: { "Cache-Control": "no-store" } });
}

export const GET = withErrorHandling(GETImpl);
