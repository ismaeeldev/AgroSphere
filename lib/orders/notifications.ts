import type { OrderStatus } from "@prisma/client";
import { inngest } from "@/lib/inngest/client";

// Module 6.5 — the ONLY place order notifications are enqueued. Always called strictly AFTER the
// transaction that changed the order has committed (never from inside one — Module 5.2's audit
// rule), and a failure to enqueue is logged, never surfaced as the transition itself failing
// (Module 5.5's delete-route lesson: a post-commit side-effect failure is not a primary failure).

const ENQUEUE_TIMEOUT_MS = 3_000;

async function sendWithTimeout(payload: Parameters<typeof inngest.send>[0]): Promise<void> {
  await Promise.race([
    inngest.send(payload),
    new Promise((_, reject) => setTimeout(() => reject(new Error("inngest.send timed out")), ENQUEUE_TIMEOUT_MS)),
  ]);
}

/** Customer-facing "your order is now X" email. Deterministic event id = Inngest-native dedup. */
export async function enqueueOrderStatusNotification(params: {
  orderId: string;
  tenantId: string;
  status: OrderStatus;
}): Promise<boolean> {
  try {
    await sendWithTimeout({
      id: `order-status:${params.orderId}:${params.status}`,
      name: "order/status-changed",
      data: params,
    });
    return true;
  } catch (err) {
    console.error(`Failed to enqueue order status notification (${params.orderId} -> ${params.status}):`, err);
    return false;
  }
}

/** Tenant-staff alert (customer self-cancellation, failed refund). */
export async function enqueueStaffOrderAlert(params: {
  orderId: string;
  tenantId: string;
  kind: "customer_cancelled" | "refund_failed";
  detail?: string;
}): Promise<boolean> {
  try {
    await sendWithTimeout({
      // refund_failed can legitimately recur for the same order (a later retry fails again), so
      // only customer_cancelled — a once-per-order event — gets a deterministic dedup id.
      ...(params.kind === "customer_cancelled" ? { id: `order-staff-alert:${params.orderId}:${params.kind}` } : {}),
      name: "order/staff-alert",
      data: params,
    });
    return true;
  } catch (err) {
    console.error(`Failed to enqueue staff order alert (${params.orderId}, ${params.kind}):`, err);
    return false;
  }
}
