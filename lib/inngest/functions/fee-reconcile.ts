import { inngest } from "@/lib/inngest/client";
import { reconcileOrderStripeFee, defaultFeeReconcileDeps, type FeeReconcileDeps, type FeeReconcileResult } from "@/lib/payments/fee-reconcile";

// Stripe fee pass-through retry job. The webhook handler reconciles inline; when Stripe/the balance
// transaction is not ready it enqueues `order/fee-reconcile.v1` and THIS function retries (Inngest backoff).
// The reconciliation is idempotent (Order.feeReconciledAt + Stripe idempotency key `<orderId>:fee-reconcile`).

/** Exported for tests: runs the job body with injectable deps and step tools. */
export async function runFeeReconcileJob(
  data: { orderId: string; tenantId: string },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Inngest's real step.run returns a Jsonify'd type
  step: { run: (id: string, fn: () => Promise<any>) => Promise<any> },
  deps: FeeReconcileDeps = defaultFeeReconcileDeps
): Promise<FeeReconcileResult> {
  const res = (await step.run("reconcile", () => reconcileOrderStripeFee(data.tenantId, data.orderId, deps))) as FeeReconcileResult;
  // Throwing makes Inngest retry the function with backoff.
  if (res.status === "failed") throw new Error(`fee reconcile pending for order ${data.orderId}: ${res.reason}`);
  return res;
}

export const orderFeeReconcile = inngest.createFunction(
  {
    id: "order-fee-reconcile",
    name: "Order - reconcile Stripe fee pass-through",
    triggers: [{ event: "order/fee-reconcile.v1" }],
    retries: 8,
  },
  async ({ event, step }) => runFeeReconcileJob(event.data as { orderId: string; tenantId: string }, step)
);
