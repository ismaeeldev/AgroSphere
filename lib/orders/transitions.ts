import type { OrderStatus } from "@prisma/client";

// Module 6.5 (SRS 3.5.1a) — the exact valid-transition table, as PURE data with no Prisma client
// import, so the same table is used by the server-side gate (lib/orders/state-machine.ts's
// transitionOrderStatus) AND by any UI that needs to render "only the valid next steps" without
// ever offering a raw dropdown of every status. There is exactly one copy of this table.

// "staff"               = SRS 3.5.1a's staff-initiated column (the generic status-action buttons)
// "system"              = the system-initiated column (Stripe webhooks, Module 8)
// "oversold_resolution" = ONLY the payment_confirmed_oversold resolution actions
export type TransitionInitiator = "staff" | "system" | "oversold_resolution";

// "To (staff-initiated)" column of SRS 3.5.1a. `delivered` is terminal for staff (refund is a
// separate, non-transition action per SRS 6.11).
export const STAFF_TRANSITIONS: Readonly<Partial<Record<OrderStatus, readonly OrderStatus[]>>> = {
  pending: ["cancelled"],
  payment_confirmed: ["processing", "cancelled"],
  processing: ["shipped", "cancelled"],
  // F-1343: a parcel that comes back undelivered goes back to processing (re-ship, cancel or refund from there) instead of being
  // falsely marked delivered, which would start the return window and send a "delivered" email.
  shipped: ["delivered", "processing"],
  delivered: [],
};

// "To (system-initiated)" column — Stripe webhooks (Module 8). payment_confirmed_oversold is the
// outcome of a FAILED stock check during the pending -> payment_confirmed attempt; it is listed so
// the gate recognises it, but transitionOrderStatus only ever enters it itself (a caller asking
// for "payment_confirmed" is redirected to it when decrementStock fails).
export const SYSTEM_TRANSITIONS: Readonly<Partial<Record<OrderStatus, readonly OrderStatus[]>>> = {
  // Module 8 audit M1: "cancelled" = checkout.session.expired (abandoned checkout; no stock was taken).
  pending: ["payment_confirmed", "payment_failed", "payment_confirmed_oversold", "cancelled"],
  // Module 8.5: -> refunded is the FULL-refund webhook outcome. The gate additionally requires its
  // internal refundIssuedByCaller flag (markOrderRefundedFromWebhook), so a plain status change can
  // never mark an order refunded.
  payment_confirmed: ["disputed", "refunded"],
  processing: ["disputed", "refunded"],
  shipped: ["disputed", "refunded"],
  delivered: ["disputed", "refunded"],
  // Webhook-confirmed full refund of an oversold order (refund issued outside the resolve route,
  // or after the resolve route's request raced the webhook). No stock was ever taken.
  payment_confirmed_oversold: ["refunded"],
  // A dispute that closed in the merchant's favour returns the order to its pre-dispute status
  // (restoreOrderAfterDisputeWon in state-machine.ts is the only caller).
  disputed: ["payment_confirmed", "processing", "shipped", "delivered"],
};

// payment_confirmed_oversold is a SIDE state with its own distinct resolution UI (6.5 UI
// Reference), not a "next step in the happy path" — so its two resolution targets live in their
// own map, keyed ONLY by payment_confirmed_oversold. They are never returned by
// getValidNextStatuses and are unreachable from any other status (Testing item 8):
//   - refunded   = "Refund & Cancel" (refundAndCancelOversoldOrder — Stripe refund + this transition;
//                  only for an order WITH a Stripe PaymentIntent)
//   - processing = "Mark Resolved Manually" (tenant sourced the shortfall elsewhere, still fulfils)
//   - cancelled  = "Cancel — No Refund Needed" (cancelOversoldOrderWithoutRefund — only for an order
//                  with NO Stripe PaymentIntent, e.g. a manual order paid off-platform: there is
//                  nothing to refund through Stripe, so staff close it with a required reason)
export const OVERSOLD_RESOLUTION_TRANSITIONS: Readonly<Partial<Record<OrderStatus, readonly OrderStatus[]>>> = {
  payment_confirmed_oversold: ["refunded", "processing", "cancelled"],
};

/**
 * The staff-facing "valid next steps" for an order — exactly SRS 3.5.1a's staff-initiated column,
 * nothing else. Drives the detail page's status-action buttons. Returns [] for terminal/side
 * states (delivered, cancelled, refunded, disputed, payment_failed, payment_confirmed_oversold —
 * the last one has its own resolution callout instead).
 */
export function getValidNextStatuses(currentStatus: OrderStatus, actorContext: "staff"): OrderStatus[] {
  if (actorContext !== "staff") return [];
  return [...(STAFF_TRANSITIONS[currentStatus] ?? [])];
}

/**
 * Whether `from -> to` is a legal transition for the given initiator. `initiator` undefined means
 * "any caller" (the union of the staff + system columns), per the 6.5 spec's "this one function serves both
 * callers". A same-status request is NOT a row in this table — transitionOrderStatus handles it as
 * an explicit no-op BEFORE ever calling this (Testing item 9).
 */
export function isAllowedTransition(
  from: OrderStatus,
  to: OrderStatus,
  initiator?: TransitionInitiator
): boolean {
  const staff = STAFF_TRANSITIONS[from] ?? [];
  const system = SYSTEM_TRANSITIONS[from] ?? [];
  const oversold = OVERSOLD_RESOLUTION_TRANSITIONS[from] ?? [];
  if (initiator === "staff") return staff.includes(to);
  if (initiator === "system") return system.includes(to);
  if (initiator === "oversold_resolution") return oversold.includes(to);
  // "Any caller" = SRS 3.5.1a's two columns only. The oversold-resolution targets need the
  // explicit "oversold_resolution" initiator, so a caller that omits `initiator` can never
  // stumble into a resolution path (e.g. oversold -> processing) it didn't deliberately choose.
  return staff.includes(to) || system.includes(to);
}

// Non-terminal statuses for the order list's default view (SRS 3.5.2: "pending through shipped").
// payment_confirmed_oversold is included because it needs action — it is additionally surfaced by
// the always-visible oversold banner regardless of the active view.
export const NON_TERMINAL_STATUSES: readonly OrderStatus[] = [
  "pending",
  "payment_confirmed",
  "payment_confirmed_oversold",
  "processing",
  "shipped",
];

/** Partial-refund annotation (Module 8.5). Status is NOT changed by a partial refund, so this is a separate marker. */
export function isPartiallyRefunded(status: OrderStatus, refundedAmount: number, total: number): boolean {
  return status !== "refunded" && refundedAmount > 0 && refundedAmount < total;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pending",
  payment_confirmed: "Payment confirmed",
  payment_confirmed_oversold: "Oversold",
  payment_failed: "Payment failed",
  processing: "Processing",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
  disputed: "Disputed",
};

// UI Reference's exact badge colour mapping.
export function orderStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case "pending":
      return "bg-warning/20 text-warning-ink";
    case "payment_confirmed":
    case "processing":
      return "bg-secondary/20 text-foreground";
    case "shipped":
      return "bg-primary/15 text-primary-ink";
    case "delivered":
      return "bg-success/20 text-success-ink";
    case "cancelled":
    case "refunded":
      return "bg-muted text-muted-foreground";
    case "disputed":
    case "payment_confirmed_oversold":
      return "bg-destructive/10 text-destructive";
    case "payment_failed":
    default:
      return "bg-destructive/10 text-destructive";
  }
}

// Staff-facing button label for each valid next status.
export const TRANSITION_ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  processing: "Mark as processing",
  shipped: "Mark as shipped",
  delivered: "Mark as delivered",
  cancelled: "Cancel order",
};

/** Human-facing order number — Order has no sequential number column, so a stable id suffix. */
export function formatOrderNumber(orderId: string): string {
  return `#${orderId.slice(-8).toUpperCase()}`;
}

export type PaymentStatusLabel = "Awaiting payment" | "Paid" | "Paid (off-platform)" | "No payment due" | "Failed" | "Refunded" | "Disputed" | "Unpaid";

/**
 * Payment status for the list/detail "payment status" badge. SRS 3.5.2 says this comes "from
 * Stripe" — Stripe (Module 8) does not exist yet, so this is DERIVED from the order's own state
 * machine position + whether a PaymentIntent is attached. Module 8 should replace this with real
 * PaymentIntent/charge status once it exists.
 */
export function derivePaymentStatus(
  status: OrderStatus,
  stripePaymentIntentId: string | null,
  cancelledBy?: "customer" | "staff" | null,
  /** SF-B audit: a fully discounted order (total 0) never had a payment: it is not "paid off-platform". */
  total?: unknown,
  /** F-3603: the order's stock was taken, i.e. payment was confirmed before the cancel (an off-platform paid order has no PaymentIntent). */
  paidBeforeCancel?: boolean,
): PaymentStatusLabel {
  switch (status) {
    case "pending":
      return "Awaiting payment";
    case "payment_failed":
      return "Failed";
    case "refunded":
      return "Refunded";
    case "disputed":
      return "Disputed";
    case "cancelled":
      // A customer self-cancellation only ever completes after its Stripe refund succeeded
      // (attemptCustomerCancellation Phase 2). A staff cancellation issues no refund at this
      // module's scope (6.5 spec: "no refund side effects beyond stock") — Module 8/6.11 owns that.
      // F-3603: an off-platform order paid before it was cancelled is money the store still holds, not "Unpaid".
      if (!stripePaymentIntentId) return paidBeforeCancel ? "Paid (off-platform)" : "Unpaid";
      return cancelledBy === "customer" ? "Refunded" : "Paid";
    default:
      if (stripePaymentIntentId) return "Paid";
      return total !== undefined && total !== null && Number(total) === 0 ? "No payment due" : "Paid (off-platform)";
  }
}
