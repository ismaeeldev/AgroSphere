import type Stripe from "stripe";
import { handleAccountStatusWebhook } from "./handlers/account-status";
import { handlePaymentConfirmation } from "./handlers/payment-confirmation";
import { handleChargeRefunded } from "./handlers/refund";
import { handleDisputeWebhook } from "./handlers/dispute";
import { handleSessionExpired } from "./handlers/session-expired";

export type StripeEventHandler = (event: Stripe.Event) => Promise<void>;

// Module 8.3 dispatch. Adding a handler (8.4/8.5) is purely additive: register it here — the
// webhook route, dedup and enqueue logic never change.
//
// Subscribe to `checkout.session.completed` and `checkout.session.expired` on the platform webhook endpoint; `payment_intent.succeeded` is NOT used for this flow since Connect destination-charge PaymentIntent events fire on the connected account, not the platform.
// (Module 8.4 registers its payment-confirmation handler for `checkout.session.completed`;
// Module 8.5 registers `charge.dispute.created|updated|closed` and `charge.refunded`.)
export const stripeEventHandlers: Record<string, StripeEventHandler> = {
  "account.updated": handleAccountStatusWebhook,
  "account.application.deauthorized": handleAccountStatusWebhook,
  "checkout.session.completed": handlePaymentConfirmation,
  // Module 8 audit M1: abandoned checkout -> cancel the pending order.
  "checkout.session.expired": handleSessionExpired,
  // Module 8.5
  "charge.refunded": handleChargeRefunded,
  "charge.dispute.created": handleDisputeWebhook,
  "charge.dispute.updated": handleDisputeWebhook,
  "charge.dispute.closed": handleDisputeWebhook,
};

/** Returns true if a handler ran, false if none is registered (not an error). */
export async function routeStripeWebhookEvent(
  event: Stripe.Event,
  handlers: Record<string, StripeEventHandler> = stripeEventHandlers
): Promise<boolean> {
  const handler = Object.prototype.hasOwnProperty.call(handlers, event.type) ? handlers[event.type] : undefined;
  if (!handler) {
    console.log(`[stripe-webhook] no handler registered for ${event.type} (${event.id}) — completing.`);
    return false;
  }
  await handler(event);
  return true;
}
