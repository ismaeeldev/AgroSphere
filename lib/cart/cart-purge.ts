// F-2126: carts that nobody has touched are deleted (CartItem and BundleCartItem cascade). A guest cart idle for 30 days and a customer cart idle
// for 90 days. Per-tenant, under the tenant's own context, like the other retention sweeps (lib/retention/contact-data.ts). Idempotent.
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";

export const GUEST_CART_IDLE_DAYS = 30;
export const CUSTOMER_CART_IDLE_DAYS = 90;

export async function purgeIdleCarts(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<{ guest: number; customer: number }> {
  const guestCutoff = new Date(now.getTime() - GUEST_CART_IDLE_DAYS * 86_400_000);
  const customerCutoff = new Date(now.getTime() - CUSTOMER_CART_IDLE_DAYS * 86_400_000);
  const tenantIds = scope.tenantId ? [scope.tenantId] : (await prisma.tenant.findMany({ where: { deletedAt: null }, select: { id: true } })).map((t) => t.id);
  let guest = 0;
  let customer = 0;
  for (const tenantId of tenantIds) {
    const r = await withTenantContext(tenantId, async (tx) => ({
      g: (await tx.cart.deleteMany({ where: { tenantId, customerId: null, updatedAt: { lt: guestCutoff } } })).count,
      c: (await tx.cart.deleteMany({ where: { tenantId, customerId: { not: null }, updatedAt: { lt: customerCutoff } } })).count,
    }));
    guest += r.g;
    customer += r.c;
  }
  return { guest, customer };
}
