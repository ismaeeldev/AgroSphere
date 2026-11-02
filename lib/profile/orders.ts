import type { OrderStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";

// Module 10.5 - the farmer's OWN orders. Scoped by (tenantId, customerId) in the query itself
// (plus RLS); uses Order's customerId index.
export type ProfileOrderRow = {
  id: string;
  orderNumber: string;
  createdAt: string;
  itemCount: number;
  total: number;
  refundedAmount: number;
  currency: string;
  status: OrderStatus;
};

export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ["pending", "payment_confirmed"];
export const canCancel = (s: OrderStatus) => CANCELLABLE_STATUSES.includes(s);
export const orderNumberOf = (id: string) => `#${id.slice(-8).toUpperCase()}`;

export async function listCustomerOrders(tenantId: string, customerId: string, limit = 200): Promise<ProfileOrderRow[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.order.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, createdAt: true, status: true, total: true, refundedAmount: true, currency: true, items: { select: { quantity: true } } },
    })
  );
  return rows.map((r) => ({
    id: r.id,
    orderNumber: orderNumberOf(r.id),
    createdAt: r.createdAt.toISOString(),
    itemCount: r.items.reduce((n, i) => n + i.quantity, 0),
    total: Number(r.total),
    refundedAmount: Number(r.refundedAmount),
    currency: r.currency,
    status: r.status,
  }));
}
