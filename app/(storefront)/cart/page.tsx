import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { CartView } from "@/components/storefront/cart/CartView";
import type { CartItem } from "@/context/CartContext";
import { getCart, getCartRecommendations, removeStaleCartItems, type CartWithItems } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";

// Module 7.4 — /cart is now a Server Component over the server-persisted cart (it was a
// "use client" page over the client-only CartContext; that markup now lives, unchanged in
// structure, in components/storefront/cart/CartView.tsx).
//
// On EVERY load: getCart (atomic find-or-create) → removeStaleCartItems (deletes lines whose
// product was archived/deactivated since it was added, returning their names) → if anything was
// removed, re-read so the page renders the cleaned cart — and, if that emptied it, the EmptyState
// (never an empty list beside a still-enabled checkout CTA). The removed names feed ONE
// consolidated Alert. Staleness is detected HERE, on cart view — not only at checkout.

// Module 9.6 (SRS 3.10.4): the tenant's SEO overrides win; otherwise the built-in title.
export async function generateMetadata(): Promise<Metadata> {
  return { title: "Your Cart", ...(await buildPageMetadata("cart")) };
}

function toCartItems(cart: CartWithItems): CartItem[] {
  return cart.items.map((l) => ({
    id: l.productId,
    name: l.name,
    price: l.price,
    priceLabel: l.priceLabel,
    currency: l.currency,
    image: l.image,
    category: l.category,
    quantity: l.quantity,
    stock: l.stock,
    role: l.role,
    strength: l.strength,
    coverage: l.coverage,
  }));
}

export default async function CartPage() {
  const ctx = await resolveStorefrontCartContext("render");
  // The layout already rendered the suspended/unknown-tenant block; a guest without a cookie
  // (proxy.ts sets it on the first Storefront request, so this is not expected) sees an empty cart.
  if (!ctx || !ctx.owner) {
    return <CartView items={[]} currency="USD" recommendations={[]} removedProductNames={[]} />;
  }

  let cart = await getCart(ctx.tenantId, ctx.owner);
  const { removedProductNames } = await removeStaleCartItems(ctx.tenantId, cart.id);
  if (removedProductNames.length > 0) cart = await getCart(ctx.tenantId, ctx.owner);

  const recommendations = await getCartRecommendations(
    ctx.tenantId,
    cart.items.map((i) => i.productId),
    4 // a couple of spares so the strip can still show 2 after an in-page add
  );

  return (
    <CartView
      items={toCartItems(cart)}
      currency={cart.currency}
      recommendations={recommendations}
      removedProductNames={removedProductNames}
    />
  );
}
