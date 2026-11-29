import { withTenantContext } from "@/lib/auth-db";
import type { CancelReason } from "@/lib/orders/cancel-reasons";

/** F-1085: store the reason on an order the CUSTOMER just cancelled (first write wins; never touches staff cancellations). Returns rows updated. */
export async function saveCancelReason(tenantId: string, orderId: string, customerId: string, reason: CancelReason): Promise<number> {
  const r = await withTenantContext(tenantId, (tx) =>
    tx.order.updateMany({ where: { id: orderId, tenantId, customerId, cancelledBy: "customer", cancelReason: null }, data: { cancelReason: reason } })
  );
  return r.count;
}
