import type { OrderStatus } from "@prisma/client";

// F-1110: a customer with an already-paid order is told that a store that is closed or has paused online payments still fulfils it.
const PAID_OPEN: readonly OrderStatus[] = ["payment_confirmed", "processing", "shipped"];

export function storeStatusNoticeForOrder(readiness: { ready: boolean; reason?: string }, status: OrderStatus): string | null {
  if (readiness.ready || !PAID_OPEN.includes(status)) return null;
  return readiness.reason === "store_closed"
    ? "The store is currently closed to new orders. Your paid order is not affected and the store will keep working on it."
    : "The store has paused new online payments. Your paid order is not affected and the store will keep working on it.";
}
