import { withTenantContext } from "@/lib/auth-db";

// SF-B: GDPR Art. 15/20 self-service export. Everything is read through withTenantContext with BOTH the tenant and the customer id
// in each where clause, so a customer can only ever receive their own rows from the store they are signed in to. Secrets
// (password hash, MFA secret, session data, Stripe ids) are never selected. Money stays as decimal strings (no float drift).

export const EXPORT_FORMAT_VERSION = 1;

export async function buildCustomerDataExport(tenantId: string, customerId: string, now = new Date()) {
  return withTenantContext(tenantId, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: customerId, tenantId },
      select: { id: true, name: true, email: true, emailVerified: true, createdAt: true },
    });
    if (!user) return null;
    const [addresses, orders, returns, wishlist, watches, reviews] = await Promise.all([
      tx.customerAddress.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: "asc" },
        select: { label: true, fullName: true, phone: true, line1: true, line2: true, city: true, region: true, postalCode: true, country: true, isDefault: true, createdAt: true },
      }),
      tx.order.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: "asc" },
        select: {
          id: true, status: true, currency: true, subtotal: true, discountAmount: true, tax: true, total: true, refundedAmount: true,
          shippingAddress: true, customerTaxId: true, createdAt: true,
          items: { select: { name: true, price: true, quantity: true } },
        },
      }),
      tx.returnRequest.findMany({
        where: { tenantId, customerId },
        orderBy: { createdAt: "asc" },
        select: { orderId: true, reason: true, note: true, status: true, createdAt: true, resolvedAt: true },
      }),
      tx.wishlist.findMany({ where: { tenantId, customerId }, select: { productId: true, createdAt: true } }),
      tx.stockWatch.findMany({ where: { tenantId, customerId }, select: { productId: true, createdAt: true } }),
      tx.productReview.findMany({ where: { tenantId, customerId }, select: { productId: true, orderId: true, rating: true, body: true, createdAt: true } }),
    ]);
    return {
      formatVersion: EXPORT_FORMAT_VERSION,
      exportedAt: now.toISOString(),
      account: { name: user.name, email: user.email, emailVerified: user.emailVerified, memberSince: user.createdAt },
      addresses,
      orders: orders.map((o) => ({
        ...o,
        subtotal: o.subtotal.toString(), discountAmount: o.discountAmount.toString(), tax: o.tax.toString(),
        total: o.total.toString(), refundedAmount: o.refundedAmount.toString(),
        items: o.items.map((i) => ({ ...i, price: i.price.toString() })),
      })),
      returnRequests: returns,
      wishlist,
      stockAlerts: watches,
      reviews,
    };
  });
}
