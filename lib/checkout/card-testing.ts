import { withTenantContext } from "@/lib/auth-db";

// F-1691: card-testing defence. Attackers run many small orders with stolen card numbers through a storefront; most fail. A customer account whose
// payments keep failing is blocked from starting new checkouts for an hour, which caps the damage (disputes, fees) without touching normal
// shoppers (one or two declines are normal). Counted from Order.status = payment_failed, so it needs no new storage.
export const FAILED_PAYMENT_LIMIT = 5;
export const FAILED_PAYMENT_WINDOW_MS = 60 * 60 * 1000;

export function tooManyFailedPayments(failedCount: number): boolean {
  return failedCount >= FAILED_PAYMENT_LIMIT;
}

export async function recentFailedPayments(tenantId: string, customerId: string, now: Date = new Date()): Promise<number> {
  const since = new Date(now.getTime() - FAILED_PAYMENT_WINDOW_MS);
  return withTenantContext(tenantId, (tx) => tx.order.count({ where: { tenantId, customerId, status: "payment_failed", createdAt: { gte: since } } }));
}
