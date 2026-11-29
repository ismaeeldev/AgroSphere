import { withTenantContext } from "@/lib/auth-db";
import { countOrderItems, orderNumberOf, type ProfileOrderRow } from "./orders-shared";

export * from "./orders-shared";

// Module 10.5 - server half: the farmer's OWN orders, scoped by (tenantId, customerId) in the query itself (plus RLS).
export async function listCustomerOrders(tenantId: string, customerId: string, limit = 200): Promise<ProfileOrderRow[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.order.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, createdAt: true, status: true, total: true, refundedAmount: true, currency: true, items: { select: { productId: true, quantity: true, bundleId: true, bundleQuantity: true } } },
    })
  );
  return rows.map((r) => ({
    id: r.id,
    orderNumber: orderNumberOf(r.id),
    createdAt: r.createdAt.toISOString(),
    itemCount: countOrderItems(r.items),
    total: Number(r.total),
    refundedAmount: Number(r.refundedAmount),
    currency: r.currency,
    status: r.status,
    reviewProductId: r.status === "delivered" ? (r.items.find((i) => i.productId)?.productId ?? null) : null,
  }));
}
