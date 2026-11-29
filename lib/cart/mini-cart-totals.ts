// F-2122: the mini-cart drawer total must include bundle lines, the same as the /cart page. Pure, so the drawer action and the tests share it.
import { formatPrice } from "@/lib/storefront/home-catalog";

export function miniCartSubtotalLabel(
  productSubtotal: number,
  currency: string,
  bundles: { unitPrice: number; quantity: number }[]
): string {
  const minor = Math.round(productSubtotal * 100) + bundles.reduce((sum, b) => sum + Math.round(b.unitPrice * 100) * b.quantity, 0);
  return formatPrice((minor / 100).toFixed(2), currency);
}
