import type { Prisma } from "@prisma/client";

/**
 * F-2405: when an order is paid, remove from the customer's cart exactly what was bought, not the whole line.
 * A line the customer raised or added to after opening Checkout keeps the difference (cart 8, ordered 5 -> cart keeps 3).
 * Loose lines are reduced by the ordered quantity (deleted when that empties them); bundle lines by the ordered bundle quantity.
 * Runs inside the confirming transaction.
 */
export async function clearPurchasedFromCart(tx: Prisma.TransactionClient, tenantId: string, customerId: string, orderId: string): Promise<void> {
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true, quantity: true, bundleId: true, bundleQuantity: true } });
  const cart = { tenantId, customerId };

  const loose = new Map<string, number>();
  const bundles = new Map<string, number>();
  for (const i of items) {
    if (i.bundleId) {
      if (!bundles.has(i.bundleId)) bundles.set(i.bundleId, i.bundleQuantity && i.bundleQuantity > 0 ? i.bundleQuantity : 1);
    } else {
      loose.set(i.productId, (loose.get(i.productId) ?? 0) + i.quantity);
    }
  }
  for (const [productId, qty] of loose) {
    await tx.cartItem.deleteMany({ where: { productId, quantity: { lte: qty }, cart } });
    await tx.cartItem.updateMany({ where: { productId, quantity: { gt: qty }, cart }, data: { quantity: { decrement: qty } } });
  }
  for (const [bundleId, qty] of bundles) {
    await tx.bundleCartItem.deleteMany({ where: { bundleId, quantity: { lte: qty }, cart } });
    await tx.bundleCartItem.updateMany({ where: { bundleId, quantity: { gt: qty }, cart }, data: { quantity: { decrement: qty } } });
  }
}
