import { withTenantContext } from "@/lib/auth-db";

// Module 12.2 - marks an order's cached invoice stale (Order.invoiceStaleAt = now()). Called by the
// Module 8.5 refund handler (the only trigger with a real call site today). Any FUTURE feature that
// edits a shipping address or corrects an order status out of the normal lifecycle MUST call this too.
export async function markInvoiceStale(tenantId: string, orderId: string): Promise<void> {
  await withTenantContext(tenantId, (tx) =>
    tx.order.updateMany({ where: { id: orderId, tenantId }, data: { invoiceStaleAt: new Date() } })
  );
}
