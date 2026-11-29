import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe/client";
import { handleChargeRefunded } from "./refund";
import { defaultGuardDeps, recordWebhookAlert, WEBHOOK_ALERT_ACTIONS, type GuardDeps } from "../webhook-guards";
import { payLog } from "@/lib/payments/log-err";

// Module 8.3 (audit M8-3 B9) — `refund.updated` / `refund.failed` / `charge.refund.updated`.
//   - A refund that settles (pending -> succeeded) re-runs the shared charge.refunded handler against
//     the CURRENT charge, so Order.refundedAmount / status catch up (the handler is idempotent).
//   - A refund that fails or is canceled is recorded as a durable staff-visible AuditLog row. The
//     cumulative refundedAmount is monotonic and only ever counts succeeded refunds (8.5 owns that).

const idOf = (v: unknown): string | null =>
  typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null;

export interface RefundUpdatedDeps {
  /** F-3607: tells the customer a refund that was e-mailed as issued did not go through. Best effort. */
  notifyCustomer?: (located: { tenantId: string; orderId: string }, refund: Stripe.Refund) => Promise<void>;
  retrieveCharge: (chargeId: string, stripeAccount?: string) => Promise<Stripe.Charge>;
  replayChargeRefunded: (event: Stripe.Event) => Promise<void>;
  guard: Pick<GuardDeps, "findOrderByPaymentIntent">;
  alert: typeof recordWebhookAlert;
}

const defaultDeps: RefundUpdatedDeps = {
  retrieveCharge: (chargeId, stripeAccount) =>
    getStripe().charges.retrieve(chargeId, undefined, stripeAccount ? { stripeAccount } : undefined),
  replayChargeRefunded: handleChargeRefunded,
  guard: defaultGuardDeps,
  alert: recordWebhookAlert,
  notifyCustomer: notifyCustomerOfFailedRefund,
};

/** F-3607: the customer's order, store name and amount, then the correction e-mail. Loaded lazily so the webhook module stays light. */
export async function notifyCustomerOfFailedRefund(located: { tenantId: string; orderId: string }, refund: Stripe.Refund): Promise<void> {
  const { withTenantContext } = await import("@/lib/auth-db");
  const { fromMinorUnits } = await import("@/lib/checkout/take-rate");
  const { sendRefundFailedEmail } = await import("@/lib/notifications/refunds-disputes");
  const found = await withTenantContext(located.tenantId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: located.orderId, tenantId: located.tenantId }, select: { currency: true, customer: { select: { name: true, email: true } } } });
    const tenant = await tx.tenant.findUnique({ where: { id: located.tenantId }, select: { name: true } });
    return order && tenant ? { order, tenantName: tenant.name } : null;
  });
  if (!found?.order.customer?.email) return;
  await sendRefundFailedEmail({
    orderId: located.orderId,
    customerEmail: found.order.customer.email,
    customerName: found.order.customer.name,
    tenantName: found.tenantName,
    currency: found.order.currency,
    refundAmount: fromMinorUnits(refund.amount ?? 0, found.order.currency),
  });
}

export async function processRefundUpdated(event: Stripe.Event, deps: RefundUpdatedDeps = defaultDeps): Promise<string> {
  const refund = event.data.object as Stripe.Refund;
  const status = refund.status ?? null;

  if (status === "succeeded") {
    const chargeId = idOf(refund.charge);
    if (!chargeId) return "no_charge";
    const charge = await deps.retrieveCharge(chargeId, event.account ?? undefined);
    await deps.replayChargeRefunded({
      ...event,
      type: "charge.refunded",
      data: { object: charge },
    } as unknown as Stripe.Event);
    return "resynced";
  }

  if (status === "failed" || status === "canceled" || event.type === "refund.failed") {
    const pi = idOf(refund.payment_intent);
    const located = pi ? await deps.guard.findOrderByPaymentIntent(pi) : null;
    await deps.alert({
      tenantId: located?.tenantId ?? null,
      action: WEBHOOK_ALERT_ACTIONS.REFUND_FAILED,
      targetType: located ? "Order" : "StripeEvent",
      targetId: located?.orderId ?? event.id,
      metadata: {
        stripeEventId: event.id,
        refundId: refund.id,
        status,
        failureReason: refund.failure_reason ?? null,
        amountMinor: refund.amount ?? null,
        currency: refund.currency ?? null,
      },
    });
    payLog.error(`[refund-updated] ${event.id}: refund ${refund.id} ${status ?? "failed"} (${refund.failure_reason ?? "no reason"}).`);
    if (located && deps.notifyCustomer) {
      await deps.notifyCustomer(located, refund).catch((err: unknown) => payLog.error(`[refund-updated] ${event.id}: customer correction not sent: ${err instanceof Error ? err.message : "error"}`));
    }
    return "failure_recorded";
  }
  return `ignored_${status ?? "unknown"}`;
}

export async function handleRefundUpdated(event: Stripe.Event): Promise<void> {
  await processRefundUpdated(event);
}
