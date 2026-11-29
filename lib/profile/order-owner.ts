import { withTenantContext } from "@/lib/auth-db";

/** True only if `orderId` is an order of THIS customer in THIS tenant. Malformed ids are simply "not owned". */
export async function customerOwnsOrder(tenantId: string, customerId: string, orderId: string): Promise<boolean> {
  if (!orderId || orderId.length > 64) return false;
  // Order has forced row-level security: a bare prisma query (no tenant context) sees zero rows, which made EVERY order "not owned".
  const row = await withTenantContext(tenantId, (tx) => tx.order.findFirst({ where: { id: orderId, tenantId, customerId }, select: { id: true } }));
  return !!row;
}
