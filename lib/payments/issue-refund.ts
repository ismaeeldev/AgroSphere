import Stripe from "stripe";
import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { fromMinorUnits, toMinorUnits } from "@/lib/checkout/take-rate";
import { logErr, payLog } from "@/lib/payments/log-err";

// ============================================================================================
// Module 8.5 (SRS 6.11 / 5.2.6 / 6.15 step 3) — THE shared refund function. Both the staff-initiated
// POST /api/dashboard/orders/[id]/refund AND 6.5's farmer-cancellation Phase 2 (plus the oversold
// "Refund & Cancel") go through here and nowhere else.
//
// - Calls Stripe on the PLATFORM account (destination charge). `reverse_transfer: true` claws the
//   money back from the TENANT's connected account (a destination-charge refund otherwise comes out
//   of the platform's own balance); `refund_application_fee: false` on EVERY call: the application fee is
//   the Stripe processing fee passed through at cost, and Stripe does NOT return its processing fee when a
//   charge is refunded, so the platform keeps the fee and the COMPANY bears the non-refundable fee on refunded
//   orders (docs/STRIPE-FEE-PASSTHROUGH.md). Refunding it would leave the platform out of pocket.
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
  /**
   * Client-generated request token (one per refund dialog open). Makes a retry of the SAME request
   * (lost response / timeout) replay the first refund instead of creating a second one.
   */
  idempotencyToken?: string;
  /**
   * Retry generation. Stripe replays a cached 4xx/5xx for the same key for 24h, so every retry after
   * a FAILED attempt must use a new generation (staff: failed audit rows so far; sweep: failures + 1).
   */
  keyVersion?: number;
}

export interface IssueRefundResult {
  success: boolean;
  refundId?: string;
  error?: string;
  message?: string;
  /** Refund amount actually requested, major units (set on success). */
  amount?: number;
  /** Failure with an unknown outcome at Stripe: retry with the SAME idempotency key generation. */
  retrySameKey?: boolean;
}

/**
 * Orders in these states took (or may have taken) a Stripe payment that staff may refund.
 * `disputed` is deliberately absent (F-413): while a chargeback is open, a staff refund would
 * return the money a second time. The dispute outcome decides the money, not a refund.
 */
export const STAFF_REFUNDABLE_STATUSES = ["payment_confirmed", "processing", "shipped", "delivered", "cancelled"] as const;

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
        refund_application_fee: false,
        reverse_transfer: true,
        metadata,
      },
      // Same order + amount + already-refunded base + actor => same key => a double submit or a
      // retried request replays the first refund instead of creating a second.
      { idempotencyKey: buildRefundIdempotencyKey({ orderId, amountMinor, refundedMinor, initiatedBy, actorUserId: params.actorUserId, paymentIntentId: params.paymentCaptured ? paymentIntentId : undefined, token: params.idempotencyToken, keyVersion: params.keyVersion }) }
    );
    // A refund can be created and still fail (closed card / bank rejection) or need customer action.
    // Only succeeded / pending count as accepted; anything else must not look like success.
    if (refund.status !== "succeeded" && refund.status !== "pending") {
      payLog.error(`[issue-refund] order=${orderId} refund=${refund.id} created with status=${refund.status} (${refund.failure_reason ?? "-"})`);
      return { ...fail("refund_not_accepted", "The payment provider could not process this refund. Please try again or refund from your Stripe dashboard."), refundId: refund.id };
    }
    payLog.info(
      `[issue-refund] order=${orderId} tenant=${tenantId} by=${initiatedBy} refund=${refund.id} amountMinor=${amountMinor} status=${refund.status}`
    );
    return { success: true, refundId: refund.id, amount: fromMinorUnits(amountMinor, order.currency) };
  } catch (err) {
    // Lost response: the refund may have been created even though we saw an error. Ask Stripe (live
    // amount_refunded) before reporting a failure, so the caller neither double-refunds nor bumps the
    // idempotency key for a refund that already exists.
    if (isAmbiguousStripeError(err)) {
      try {
        const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] });
        const charge = pi.latest_charge as Stripe.Charge | null;
        if (charge && typeof charge !== "string" && charge.amount_refunded >= stripeRefundedMinor + amountMinor) {
          payLog.warn(`[issue-refund] order=${orderId} response lost but Stripe shows the refund (amount_refunded=${charge.amount_refunded}) - treating as success.`);
          return { success: true, amount: fromMinorUnits(amountMinor, order.currency) };
        }
      } catch (verifyErr) {
        logErr(`[issue-refund] order=${orderId} could not verify lost refund response:`, verifyErr);
      }
      // Not (verifiably) created: a retry must reuse the SAME key (Stripe never executed it, or replays
      // the original result), so flag it so the caller does not advance the key generation.
      return { ...stripeFailure(orderId, err), retrySameKey: true };
    }
    return stripeFailure(orderId, err);
  }
}

/** Network / 5xx-style failures where the outcome at Stripe is unknown. */
function isAmbiguousStripeError(err: unknown): boolean {
  if (!(err instanceof Stripe.errors.StripeError)) return false;
  return err.type === "StripeConnectionError" || err.type === "StripeAPIError" || (typeof err.statusCode === "number" && err.statusCode >= 500);
}

export function buildRefundIdempotencyKey(p: {
  orderId: string;
  amountMinor: number;
  refundedMinor: number;
  initiatedBy: string;
  actorUserId?: string;
  paymentIntentId?: string;
  token?: string;
  keyVersion?: number;
}): string {
  const v = p.keyVersion && p.keyVersion > 0 ? `:v${p.keyVersion}` : "";
  const pi = p.paymentIntentId ? `:${p.paymentIntentId}` : "";
  // With a request token the key must NOT depend on Stripe's moving amount_refunded: a retry after a
  // lost response sees a larger base and would otherwise mint a new key (= a second refund).
  if (p.token) return `refund:${p.orderId}:${p.token.slice(0, 64)}${pi}${v}`;
  return `refund:${p.orderId}:${p.amountMinor}:${p.refundedMinor}:${p.initiatedBy}:${p.actorUserId ?? "-"}${pi}${v}`;
}

/** F-3608: actionable staff text for the Stripe refund codes that come up in practice. Raw Stripe text never reaches the browser. */
export const REFUND_FAILURE_MESSAGES: Record<string, string> = {
  balance_insufficient: "The store's Stripe balance is too low to return this amount right now. Top up the Stripe balance or wait for pending payouts, then try again.",
  charge_disputed: "This payment is under a dispute, so it cannot be refunded from here. Respond to the dispute in Stripe first.",
  amount_too_large: "The amount is more than can still be refunded on this payment. Check the amount and try again.",
  payment_intent_unexpected_state: "The payment is not in a state that can be refunded yet. Wait a few minutes and try again.",
  charge_expired_for_capture: "This payment expired before it was captured, so there is nothing to refund through Stripe. Record the refund outside the app.",
};
export const REFUND_FAILURE_DEFAULT = "The payment provider rejected the refund. Please try again, or contact support if it keeps failing.";
export function refundFailureMessage(code: string | null | undefined): string {
  return (code && REFUND_FAILURE_MESSAGES[code]) || REFUND_FAILURE_DEFAULT;
}

function stripeFailure(orderId: string, err: unknown): IssueRefundResult {
  if (err instanceof Stripe.errors.StripeError) {
    payLog.error(`[issue-refund] order=${orderId} Stripe ${err.type}/${err.code ?? "-"}: ${err.message}`);
    if (err.code === "charge_already_refunded") {
      return fail("already_fully_refunded", "This order has already been fully refunded.");
    }
    // Never hand raw Stripe text to the browser; the full message is in the server log above.
    return fail(err.code ?? "stripe_error", refundFailureMessage(err.code));
  }
  logErr(`[issue-refund] order=${orderId} unexpected failure:`, err);
  return fail("refund_failed", "The refund could not be issued.");
}
