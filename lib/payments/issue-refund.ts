import Stripe from "stripe";
import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { fromMinorUnits, toMinorUnits } from "@/lib/checkout/take-rate";

// ============================================================================================
// Module 8.5 (SRS 6.11 / 5.2.6 / 6.15 step 3) — THE shared refund function. Both the staff-initiated
// POST /api/dashboard/orders/[id]/refund AND 6.5's farmer-cancellation Phase 2 (plus the oversold
// "Refund & Cancel") go through here and nowhere else.
//
// - Calls Stripe on the PLATFORM account (destination charge). `reverse_transfer: true` claws the
//   money back from the TENANT's connected account (a destination-charge refund otherwise comes out
//   of the platform's own balance); `refund_application_fee: true` is set on EVERY call and Stripe
//   prorates the fee reversal itself for full and partial refunds — no fee amount is ever computed.
// - NEVER writes Order.status or Order.refundedAmount: the charge.refunded webhook confirms
//   (lib/stripe/handlers/refund.ts), consistent with "webhook confirms, doesn't assume".
// - Must NOT be called inside an open database transaction (external call, Module 5.2's rule).
// - Never throws for an ordinary Stripe/validation failure: resolves { success: false, error }.
// ============================================================================================

export interface IssueRefundParams {
  tenantId: string;
  orderId: string;
  amount: "full" | number; // number = major currency units; "full" = whatever is still refundable
  initiatedBy: "staff" | "customer" | "system";
  /**
   * System late-payment refund only (Module 8 audit H2): the caller knows a payment was captured
   * for an order whose status says otherwise (cancelled / payment_failed / refunded), so the
   * "not paid" status guard is skipped and this PaymentIntent is refunded instead of the order's.
   */
  paymentCaptured?: { paymentIntentId: string };
  actorUserId?: string;
  /** Display name snapshot of the staff actor (goes into the Stripe refund metadata -> audit log). */
  actorName?: string;
}

export interface IssueRefundResult {
  success: boolean;
  refundId?: string;
  error?: string;
  message?: string;
  /** Refund amount actually requested, major units (set on success). */
  amount?: number;
}

/** Orders in these states took (or may have taken) a Stripe payment that staff may refund. */
export const STAFF_REFUNDABLE_STATUSES = ["payment_confirmed", "processing", "shipped", "delivered"] as const;

export function remainingRefundable(totalMinor: number, refundedMinor: number): number {
  return Math.max(0, totalMinor - refundedMinor);
}

function fail(error: string, message: string): IssueRefundResult {
  return { success: false, error, message };
}

export async function issueRefund(params: IssueRefundParams): Promise<IssueRefundResult> {
  const { tenantId, orderId, amount, initiatedBy } = params;

  const order = await withTenantContext(tenantId, (tx) =>
    tx.order.findFirst({
      where: { id: orderId, tenantId },
      select: { status: true, total: true, currency: true, refundedAmount: true, stripePaymentIntentId: true },
    })
  );
  if (!order) return fail("not_found", "Order not found.");
  const paymentIntentId = params.paymentCaptured?.paymentIntentId ?? order.stripePaymentIntentId;
  if (!paymentIntentId) {
    return fail("no_payment_intent", "This order has no Stripe payment to refund (it was paid off-platform).");
  }
  if (!params.paymentCaptured && (order.status === "pending" || order.status === "payment_failed")) {
    return fail("not_paid", "No payment was taken for this order, so there is nothing to refund.");
  }

  const stripe = getStripe();
  let totalMinor: number;
  let stripeRefundedMinor: number;
  try {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
    const charge = pi.latest_charge as Stripe.Charge | null;
    if (!charge || typeof charge === "string") return fail("no_charge", "The payment has no captured charge to refund.");
    // Cap = what was actually charged on the PaymentIntent (the true "never refund more" bound).
    totalMinor = charge.amount;
    stripeRefundedMinor = charge.amount_refunded;
  } catch (err) {
    return stripeFailure(orderId, err);
  }

  // Webhook lag guard: the DB figure (webhook-confirmed) can trail Stripe by seconds, so the larger
  // of the two is what has really been refunded already.
  // (A late-captured payment is a different PaymentIntent from the one Order.refundedAmount tracks.)
  const dbRefundedMinor = params.paymentCaptured ? 0 : toMinorUnits(Number(order.refundedAmount), order.currency);
  const refundedMinor = Math.max(dbRefundedMinor, stripeRefundedMinor);
  const remainingMinor = remainingRefundable(totalMinor, refundedMinor);
  if (remainingMinor <= 0) {
    return fail("already_fully_refunded", "This order has already been fully refunded.");
  }

  let amountMinor: number;
  if (amount === "full") {
    amountMinor = remainingMinor;
  } else {
    if (!Number.isFinite(amount) || amount <= 0) return fail("invalid_amount", "Enter a refund amount greater than zero.");
    amountMinor = toMinorUnits(amount, order.currency);
    if (amountMinor <= 0) return fail("invalid_amount", "Enter a refund amount greater than zero.");
    if (amountMinor > remainingMinor) {
      return fail(
        "exceeds_refundable",
        `You can refund at most ${fromMinorUnits(remainingMinor, order.currency).toFixed(2)} ${order.currency} on this order.`
      );
    }
  }

  const metadata: Record<string, string> = { orderId, tenantId, initiatedBy };
  if (params.actorUserId) metadata.actorUserId = params.actorUserId;
  if (params.actorName) metadata.actorName = params.actorName.slice(0, 200);

  try {
    const refund = await stripe.refunds.create(
      {
        payment_intent: paymentIntentId,
        amount: amountMinor,
        refund_application_fee: true,
        reverse_transfer: true,
        metadata,
      },
      // Same order + amount + already-refunded base + actor => same key => a double submit or a
      // retried request replays the first refund instead of creating a second.
      { idempotencyKey: `refund:${orderId}:${amountMinor}:${refundedMinor}:${initiatedBy}:${params.actorUserId ?? "-"}${params.paymentCaptured ? `:${paymentIntentId}` : ""}` }
    );
    console.log(
      `[issue-refund] order=${orderId} tenant=${tenantId} by=${initiatedBy} refund=${refund.id} amountMinor=${amountMinor} status=${refund.status}`
    );
    return { success: true, refundId: refund.id, amount: fromMinorUnits(amountMinor, order.currency) };
  } catch (err) {
    return stripeFailure(orderId, err);
  }
}

function stripeFailure(orderId: string, err: unknown): IssueRefundResult {
  if (err instanceof Stripe.errors.StripeError) {
    console.error(`[issue-refund] order=${orderId} Stripe ${err.type}/${err.code ?? "-"}: ${err.message}`);
    if (err.code === "charge_already_refunded") {
      return fail("already_fully_refunded", "This order has already been fully refunded.");
    }
    return fail(err.code ?? "stripe_error", err.message);
  }
  console.error(`[issue-refund] order=${orderId} unexpected failure:`, err);
  return fail("refund_failed", err instanceof Error ? err.message : "The refund could not be issued.");
}
