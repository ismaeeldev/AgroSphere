import type { OrderStatus } from "@prisma/client";

// SF2: the customer-facing order tracking timeline. PURE: derived from the order's current status, its creation time and the
// status-change audit rows (Order has no status-history table; every transition is written to AuditLog by the state machine).
// The main path is Placed -> Paid -> Preparing -> Shipped -> Delivered; a terminal side outcome (payment failed, cancelled,
// refunded, disputed, needs review) replaces the unreached remainder instead of showing steps that will never happen.

export type TimelineStepState = "done" | "current" | "upcoming" | "problem";
export type TimelineStep = { key: string; label: string; hint: string; state: TimelineStepState; at: string | null };
export type StatusChange = { to: OrderStatus; at: string };

const MAIN: { key: string; label: string; hint: string; reached: OrderStatus[] }[] = [
  { key: "placed", label: "Order placed", hint: "We have your order.", reached: ["pending"] },
  { key: "paid", label: "Payment confirmed", hint: "Your payment was received.", reached: ["payment_confirmed"] },
  { key: "processing", label: "Being prepared", hint: "The store is packing your order.", reached: ["processing"] },
  { key: "shipped", label: "On its way", hint: "Your order has left the store.", reached: ["shipped"] },
  { key: "delivered", label: "Delivered", hint: "Your order has arrived.", reached: ["delivered"] },
];

/** Rank of a status on the main path (0..4); -1 for side outcomes. */
function rank(s: OrderStatus): number {
  if (s === "pending") return 0;
  if (s === "payment_confirmed") return 1;
  if (s === "processing") return 2;
  if (s === "shipped") return 3;
  if (s === "delivered") return 4;
  return -1;
}

const SIDE: Partial<Record<OrderStatus, { label: string; hint: string }>> = {
  payment_failed: { label: "Payment did not go through", hint: "No order was placed and nothing was charged. Your cart is saved." },
  cancelled: { label: "Order cancelled", hint: "This order was cancelled. If you were charged, the payment is refunded to your card." }, // F-2441: an abandoned checkout was never charged
  refunded: { label: "Order refunded", hint: "Your payment was refunded. Banks can take a few days to show it." },
  disputed: { label: "Under review", hint: "Your bank opened a payment review. The store will contact you." },
  payment_confirmed_oversold: { label: "Needs the store's attention", hint: "An item sold out as you paid. The store will contact you shortly." },
};

export function buildOrderTimeline(status: OrderStatus, createdAt: string, changes: StatusChange[]): TimelineStep[] {
  const at = (s: OrderStatus): string | null => {
    const hit = [...changes].reverse().find((c) => c.to === s);
    return hit?.at ?? null;
  };
  const cur = rank(status);
  if (cur >= 0) {
    return MAIN.map((m, i) => ({
      key: m.key,
      label: m.label,
      hint: m.hint,
      state: i < cur ? "done" : i === cur ? (cur === 4 ? "done" : "current") : "upcoming",
      at: i === 0 ? createdAt : at(m.reached[0]),
    }));
  }
  // Side outcome: show how far the order got on the main path (from the audit trail), then the outcome.
  const reachedRank = Math.max(0, ...changes.map((c) => rank(c.to)));
  const steps: TimelineStep[] = MAIN.slice(0, reachedRank + 1).map((m, i) => ({
    key: m.key,
    label: m.label,
    hint: m.hint,
    state: "done" as const,
    at: i === 0 ? createdAt : at(m.reached[0]),
  }));
  const side = SIDE[status] ?? { label: status, hint: "" };
  steps.push({ key: status, label: side.label, hint: side.hint, state: "problem", at: at(status) });
  return steps;
}

export const TRACKING_COPY: Record<string, string> = {
  pending: "Waiting for your payment to be confirmed.",
  payment_confirmed: "Paid. The store will start preparing your order.",
  processing: "The store is preparing your order.",
  shipped: "Your order is on its way.",
  delivered: "Delivered. Thank you for shopping with us.",
};
