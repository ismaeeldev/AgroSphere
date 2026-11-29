import type { OrderStatus } from "@prisma/client";
import { inngest } from "@/lib/inngest/client";
import { writeOutbox } from "@/lib/notifications/outbox";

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
      name: "order/status-changed.v1",
      data: params,
    });
    return true;
  } catch (err) {
    console.error(`Failed to enqueue order status notification (${params.orderId} -> ${params.status}):`, err);
    // Not lost: park it in the durable outbox; the 5-minute retry job re-sends it.
    await writeOutbox({
      tenantId: params.tenantId,
      kind: "order_status",
      dedupeKey: `order-status:${params.orderId}:${params.status}`,
      payload: params,
      lastError: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

/** Tenant-staff alert (new paid order, customer self-cancellation, failed refund). */
export async function enqueueStaffOrderAlert(params: {
  orderId: string;
  tenantId: string;
  kind: "customer_cancelled" | "refund_failed" | "new_order";
  detail?: string;
}): Promise<boolean> {
  // customer_cancelled and new_order are once-per-order events (deterministic dedup id); refund_failed can legitimately recur.
  const onceOnly = params.kind === "customer_cancelled" || params.kind === "new_order";
  const dedupeKey =
    onceOnly
      ? `order-staff-alert:${params.orderId}:${params.kind}`
      : `order-staff-alert:${params.orderId}:${params.kind}:${Date.now()}`;
  try {
    await sendWithTimeout({
      // refund_failed can legitimately recur for the same order (a later retry fails again), so
      // only customer_cancelled — a once-per-order event — gets a deterministic dedup id.
      ...(onceOnly ? { id: `order-staff-alert:${params.orderId}:${params.kind}` } : {}),
      name: "order/staff-alert.v1",
      data: params,
    });
    return true;
  } catch (err) {
    console.error(`Failed to enqueue staff order alert (${params.orderId}, ${params.kind}):`, err);
    await writeOutbox({
      tenantId: params.tenantId,
      kind: "staff_alert",
      dedupeKey,
      payload: params,
      lastError: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
