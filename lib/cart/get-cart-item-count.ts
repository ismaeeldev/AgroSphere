import { withTenantContext } from "@/lib/auth-db";
import { VISIBLE_PRODUCT } from "@/lib/storefront/home-catalog";

// ============================================================================================
// Module 7.1's navbar cart-badge contract, implemented for real by Module 7.4. The signature is
// EXACTLY the one 7.1 declared (docs/master-guide/07-storefront-commerce-core/7.4-cart.md, Master
// Prompt step 6) — do not change it:
//
//   getCartItemCount(tenantId: string, customerId?: string, anonymousId?: string): Promise<number>
//
//  - Reads the persisted Cart/CartItem (lib/cart/cart.ts) for a logged-in customer (customerId,
//    which wins when both are passed — a logged-in customer's badge is their account cart) or a
//    guest (anonymousId, lib/guest-identity.ts's verified cookie value).
//  - Returns the SUM of line-item quantities (what the original CartContext's `totalItems` showed),
//    and 0 when neither identity is supplied or no cart exists. READ-ONLY: it never creates a Cart
//    row (only getCart/addToCart do), so rendering the navbar for every visitor writes nothing.
//  - Lines whose product is archived/deactivated are excluded — they are about to be removed on
//    the next cart view (removeStaleCartItems), so the badge never advertises them.
//  - Never throws: a failed read renders the badge as 0 rather than breaking the whole layout.
// ============================================================================================
export async function getCartItemCount(
  tenantId: string,
  customerId?: string,
  anonymousId?: string
): Promise<number> {
  const cartWhere = customerId
    ? { tenantId, customerId }
    : anonymousId
      ? { tenantId, anonymousId }
      : null;
  if (!cartWhere) return 0;
  try {
    // F-2121: the badge counts bundle lines too (the cart page shows them). F-2124: sold-out lines are not purchasable, so they are not counted.
    const [agg, bundles] = await withTenantContext(tenantId, async (tx) => [
      await tx.cartItem.aggregate({ _sum: { quantity: true }, where: { cart: cartWhere, product: { ...VISIBLE_PRODUCT, stock: { gt: 0 } } } }),
      await tx.bundleCartItem.aggregate({ _sum: { quantity: true }, where: { cart: cartWhere, bundle: { isActive: true } } }),
    ]);
    return (agg._sum.quantity ?? 0) + (bundles._sum.quantity ?? 0);
  } catch (err) {
    console.error("[cart] getCartItemCount failed; rendering badge as 0", err);
    return 0;
  }
}
