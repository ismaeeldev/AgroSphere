import type Stripe from "stripe";

// F-207: when the customer lands back from Stripe and the payment webhook has not moved the order yet, ask Stripe directly and run the SAME idempotent
// confirmation handler the webhook and the sweep use (row-locked, amount-checked). The webhook stays authoritative: a later webhook replay is a no-op.
export interface ReconcileOnReturnDeps {
  retrieveSession: (id: string) => Promise<Stripe.Checkout.Session>;
  confirmPayment: (event: Stripe.Event) => Promise<void>;
}

const THROTTLE_MS = 8_000;
const lastTry = new Map<string, number>();

export function resetReconcileThrottle(): void { lastTry.clear(); }

export function isPaidSession(s: Pick<Stripe.Checkout.Session, "status" | "payment_status">): boolean {
  return s.status === "complete" && (s.payment_status === "paid" || s.payment_status === "no_payment_required");
}

/** Returns true when a confirmation was attempted (caller re-reads the order status). Never throws. */
export async function reconcileOrderOnReturn(
  order: { id: string; status: string; stripeCheckoutSessionId: string | null },
  deps: ReconcileOnReturnDeps,
  now: number = Date.now(),
): Promise<boolean> {
  if (order.status !== "pending" || !order.stripeCheckoutSessionId) return false;
  const last = lastTry.get(order.id);
  if (last !== undefined && now - last < THROTTLE_MS) return false;
  lastTry.set(order.id, now);
  if (lastTry.size > 5000) lastTry.clear();
  try {
    const session = await deps.retrieveSession(order.stripeCheckoutSessionId);
    if (!isPaidSession(session) || session.client_reference_id !== order.id) return false;
    await deps.confirmPayment({ id: `evt_return_${session.id}`, type: "checkout.session.completed", object: "event", data: { object: session } } as unknown as Stripe.Event);
    return true;
  } catch (err) {
    console.error("[checkout] return reconciliation failed", { orderId: order.id, message: (err as { message?: string })?.message });
    return false;
  }
}
