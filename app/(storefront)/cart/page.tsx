import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { CartView } from "@/components/storefront/cart/CartView";
import type { CartItem } from "@/context/CartContext";
import { getCart, getCartRecommendations, peekCart, removeStaleCartItems, type CartWithItems, cartPriceNotices } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { getCartBundleViews, removeStaleBundleLines } from "@/lib/bundles/server";
import { getPaymentReadiness } from "@/lib/checkout/readiness";
import { getStorePolicies } from "@/lib/store-policies/server";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { formatPrice } from "@/lib/storefront/home-catalog";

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
  return { title: "Your Cart", ...(await buildPageMetadata("cart")), robots: { index: false, follow: false } };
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
    sellable: l.sellable,
    volumeUnitPrice: l.volumeUnitPrice,
    volumeTiers: l.volumeTiers,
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
  // F-2127: a read must not write. A visitor with no cart yet gets the empty cart without a Cart row being created (getCart upserts).
  if (!(await peekCart(ctx.tenantId, ctx.owner))) {
    return <CartView items={[]} currency="USD" recommendations={[]} removedProductNames={[]} />;
  }

  // SF2 perf: independent reads run together (the old version was ~7 sequential Neon transactions). Stage 1: the cart plus everything that
  // does not depend on it (payment readiness, chrome, plan, store policies). Stage 2: stale-line cleanup, bundle views and the
  // recommendations in parallel. The cart is re-read only when a stale product line was actually removed.
  const [cart0, readiness, chrome, resolved, policies] = await Promise.all([
    getCart(ctx.tenantId, ctx.owner),
    getPaymentReadiness(ctx.tenantId),
    getStorefrontChromeData(ctx.tenantId),
    resolveStorefrontTenant(),
    getStorePolicies(ctx.tenantId),
  ]);
  const [{ removedProductNames: removedProducts }, { removedNames: removedBundles }] = await Promise.all([
    removeStaleCartItems(ctx.tenantId, cart0.id),
    // Module 12.3: retired bundles (or a plan that lost the feature) are cleaned the same way and announced in the same single removal Alert.
    removeStaleBundleLines(ctx.tenantId, cart0.id),
  ]);
  const removedProductNames = [...removedProducts, ...removedBundles].sort((x, y) => x.localeCompare(y));
  // The demo store has payments off by design but lets visitors walk through checkout, so its cart is not "paused" (its checkout page explains it).
  const paymentsPaused = readiness.ready || readiness.isDemo
    ? null
    : { storeName: chrome.tenantName || "This store", support: readiness.support, nearbyHelp: resolved.kind === "active" && resolved.tenant.plan !== "startup" };

  const [cart, bundleLines] = await Promise.all([
    removedProducts.length > 0 ? getCart(ctx.tenantId, ctx.owner) : Promise.resolve(cart0),
    getCartBundleViews(ctx.tenantId, cart0.id),
  ]);
  // F-2132: never suggest a product already in the cart or inside a bundle in the cart.
  const recommendations = await getCartRecommendations(
    ctx.tenantId,
    [...cart.items.map((i) => i.productId), ...bundleLines.flatMap((b) => b.constituents.map((c) => c.productId))],
    4 // a couple of spares so the strip can still show 2 after an in-page add
  );

  return (
    <CartView
      items={toCartItems(cart)}
      // F-2144: a bundle line whose price moved since it was added gets the same notice as a product line.
      priceNotices={[
        ...cartPriceNotices(cart.items),
        ...bundleLines.flatMap((b) => (b.priceChanged && b.addedPrice !== null ? [{ productId: b.bundleId, name: b.name, from: formatPrice(b.addedPrice.toFixed(2), b.currency), to: formatPrice(b.unitPrice.toFixed(2), b.currency) }] : [])),
      ]}
      currency={cart.currency}
      recommendations={recommendations}
      removedProductNames={removedProductNames}
      bundleLines={bundleLines}
      paymentsPaused={paymentsPaused}
      policies={{ minimumOrderAmount: policies.minimumOrderAmount, deliveryLeadTime: policies.deliveryLeadTime }}
    />
  );
}
