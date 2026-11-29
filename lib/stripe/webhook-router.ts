import type Stripe from "stripe";
import { handleAccountStatusWebhook } from "./handlers/account-status";
import { handlePaymentConfirmation } from "./handlers/payment-confirmation";
import { handleChargeRefunded } from "./handlers/refund";
import { handleDisputeWebhook } from "./handlers/dispute";
import { handleSessionExpired } from "./handlers/session-expired";
import { handleInvoicePaymentFailed, handleInvoicePaymentSucceeded, handleInvoiceVoided, handleInvoiceUncollectible, handleInvoiceDeleted } from "./handlers/platform-billing";
import { handleSubscriptionCheckoutCompleted } from "@/lib/billing/subscription-checkout";
import { handleSubscriptionDeleted } from "./handlers/subscription-deleted";
import { handlePayoutFailed } from "./handlers/payout-failed";
import { handleSubscriptionUpdated } from "./handlers/subscription-updated";
import { handleAsyncPaymentFailed, handleAsyncPaymentSucceeded } from "./handlers/async-payment";
import { handleRefundUpdated } from "./handlers/refund-updated";
import { preflightEvent } from "./webhook-guards";
import { payLog } from "@/lib/payments/log-err";

export type StripeEventHandler = (event: Stripe.Event) => Promise<void>;

/**
 * Wraps a money-affecting handler with the webhook preflight (audit M8-3 B1/B2): cross-tenant events
 * are rejected + alerted, and a refund/dispute that cannot be matched yet (or hits a still-pending
 * order) throws EventParkedError so the Inngest job retries instead of silently acking.
 */
export function guarded(handler: StripeEventHandler): StripeEventHandler {
  return async (event) => {
    if ((await preflightEvent(event)) === "skip") return;
    await handler(event);
  };
}

// Module 8.3 dispatch. Adding a handler (8.4/8.5) is purely additive: register it here — the
// webhook route, dedup and enqueue logic never change. The set of KEYS is the event-type allowlist
// the receiver accepts (see ACCEPTED_EVENT_TYPES in webhook.ts; a test keeps the two in sync).
//
// Subscribe to `checkout.session.completed`, `checkout.session.expired` and the two
// `checkout.session.async_payment_*` events on the platform webhook endpoint; `payment_intent.succeeded`
// is NOT used for this flow since Connect destination-charge PaymentIntent events fire on the
// connected account, not the platform.
export const stripeEventHandlers: Record<string, StripeEventHandler> = {
  "account.updated": handleAccountStatusWebhook,
  "account.application.deauthorized": handleAccountStatusWebhook,
  // SD-101: a subscription-mode session is the tenant's PLATFORM subscription (no order); everything else is an order payment.
  "checkout.session.completed": (event) =>
    (event.data.object as { mode?: string }).mode === "subscription" ? handleSubscriptionCheckoutCompleted(event) : guarded(handlePaymentConfirmation)(event),
  // Delayed-notification payment methods (audit M8-3 B4).
  "checkout.session.async_payment_succeeded": guarded(handleAsyncPaymentSucceeded),
  "checkout.session.async_payment_failed": guarded(handleAsyncPaymentFailed),
  // Module 8 audit M1: abandoned checkout -> cancel the pending order.
  "checkout.session.expired": guarded(handleSessionExpired),
  // Module 8.5
  "charge.refunded": guarded(handleChargeRefunded),
  "charge.dispute.created": guarded(handleDisputeWebhook),
  "charge.dispute.updated": guarded(handleDisputeWebhook),
  "charge.dispute.closed": guarded(handleDisputeWebhook),
  // Failed / settling refunds (audit M8-3 B9).
  "refund.updated": guarded(handleRefundUpdated),
  "refund.failed": guarded(handleRefundUpdated),
  "charge.refund.updated": guarded(handleRefundUpdated),
  // Module 13.1: platform-account subscription invoices (events without an `account` field; the handlers ignore Connect events).
  "invoice.payment_failed": handleInvoicePaymentFailed,
  "invoice.payment_succeeded": handleInvoicePaymentSucceeded,
  "invoice.voided": handleInvoiceVoided,
  "invoice.marked_uncollectible": handleInvoiceUncollectible,
  "invoice.deleted": handleInvoiceDeleted,
  // Audit B-08: subscription cancelled in Stripe -> suspend (billing) instead of running unbilled.
  "customer.subscription.deleted": handleSubscriptionDeleted,
  "customer.subscription.updated": handleSubscriptionUpdated,
  // F-3914: a store's payout failed (Connect account): staff alert.
  "payout.failed": handlePayoutFailed,
};

/** Returns true if a handler ran, false if none is registered (not an error). */
export async function routeStripeWebhookEvent(
  event: Stripe.Event,
  handlers: Record<string, StripeEventHandler> = stripeEventHandlers
): Promise<boolean> {
  const handler = Object.prototype.hasOwnProperty.call(handlers, event.type) ? handlers[event.type] : undefined;
  if (!handler) {
    payLog.info(`[stripe-webhook] no handler registered for ${event.type} (${event.id}) — completing.`);
    return false;
  }
  await handler(event);
  return true;
}
