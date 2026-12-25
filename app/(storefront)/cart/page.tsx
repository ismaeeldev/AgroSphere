import type { Metadata } from "next";
import type { ComponentProps } from "react";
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
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { LockedRegion } from "@/components/storefront/edit/LockedRegion";
import { templateSlots } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy } from "@/lib/storefront/page-copy";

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

type CartViewProps = ComponentProps<typeof CartView>;
const EMPTY_CART: CartViewProps = { items: [], currency: "USD", recommendations: [], removedProductNames: [] };

// 17.10 10.3d: the page frame (header copy + owner slots) is CMS-driven; the cart itself (lines, quantities, totals, coupon, checkout button) is
// ALWAYS CartView inside the locked region. In the editor canvas no cart is read at all (never a visitor's lines), only the empty cart renders.
export default async function CartPage() {
  const resolved = await resolveStorefrontTenant();
  const tenantId = resolved.kind === "active" ? resolved.tenant.tenantId : undefined;
  const editMode = tenantId ? await isEditModeFor(tenantId) : false; // false for every visitor
  const copy = tenantId ? await getPageCopy("cart") : {};
  const banner = (
    <CmsPageBanner
      copy={copy["page-header"]}
      edit={editMode ? buildSectionEdit("cart", "page-header") : undefined}
      tenantId={tenantId}
      image="/images/storefront/banner-fieldwork.webp"
      eyebrow="Secure checkout"
      defaultTitle={<>Your <span className="text-white">Cart</span></>}
      defaultIntro="Review your products, adjust quantities and check out when you are ready."
    />
  );
  const parts = templateSlots({ pageKey: "cart", editMode, tenantId });
  const props = editMode ? EMPTY_CART : await loadCartProps();
  return (
    <>
      {parts.bridge}
      <LockedRegion regionId="cart-core" label="Line items, totals, coupon, checkout button" editMode={editMode}>
        <CartView {...props} banner={banner} above={parts.above} below={parts.below} />
      </LockedRegion>
    </>
  );
}

async function loadCartProps(): Promise<CartViewProps> {
  const ctx = await resolveStorefrontCartContext("render");
  // The layout already rendered the suspended/unknown-tenant block; a guest without a cookie
  // (proxy.ts sets it on the first Storefront request, so this is not expected) sees an empty cart.
  if (!ctx || !ctx.owner) {
    return EMPTY_CART;
  }
  // F-2127: a read must not write. A visitor with no cart yet gets the empty cart without a Cart row being created (getCart upserts).
  if (!(await peekCart(ctx.tenantId, ctx.owner))) {
    return EMPTY_CART;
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

  return {
    items: toCartItems(cart),
    // F-2144: a bundle line whose price moved since it was added gets the same notice as a product line.
    priceNotices: [
      ...cartPriceNotices(cart.items),
      ...bundleLines.flatMap((b) => (b.priceChanged && b.addedPrice !== null ? [{ productId: b.bundleId, name: b.name, from: formatPrice(b.addedPrice.toFixed(2), b.currency), to: formatPrice(b.unitPrice.toFixed(2), b.currency) }] : [])),
    ],
    currency: cart.currency,
    recommendations,
    removedProductNames,
    bundleLines,
    paymentsPaused,
    policies: { minimumOrderAmount: policies.minimumOrderAmount, deliveryLeadTime: policies.deliveryLeadTime },
  };
}
