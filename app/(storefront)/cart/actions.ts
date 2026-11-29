"use server";

import { acknowledgePriceChange, removeCartItem, updateCartItemQuantity, type UpdateQuantityOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { removeBundleFromCartTouching, updateBundleCartQuantity, type UpdateBundleQtyOutcome } from "@/lib/bundles/server";

// Module 7.4 — the /cart page's mutations. Thin "use server" layer only: tenant from the request's
// subdomain, owner from the customer session / guest cookie (lib/cart/cart-owner.ts); all checks
// (ownership via the owner-keyed cart lookup, stock cap, product availability) live in
// lib/cart/cart.ts. A client can only ever touch lines in ITS OWN cart — productId is looked up
// inside the cart resolved from the caller's identity, never by a client-supplied cart id.

const UNAVAILABLE = { ok: false as const, error: "not_found" as const, message: "This store is currently unavailable." };

export async function updateCartItemQuantityAction(productId: string, quantity: number): Promise<UpdateQuantityOutcome> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return UNAVAILABLE;
  return updateCartItemQuantity(ctx.tenantId, ctx.owner, productId, quantity);
}

// F-2104: the customer dismissed the price-changed notice for this line; accept the current price as the new baseline.
export async function acknowledgePriceChangeAction(productId: string): Promise<{ acknowledged: boolean }> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { acknowledged: false };
  return acknowledgePriceChange(ctx.tenantId, ctx.owner, productId);
}

export async function removeCartItemAction(productId: string): Promise<{ removed: boolean }> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { removed: false };
  return removeCartItem(ctx.tenantId, ctx.owner, productId);
}

// Module 12.3 - bundle lines. Same trust model: the bundle is looked up inside the caller's own cart.
export async function updateBundleCartQuantityAction(bundleId: string, quantity: number): Promise<UpdateBundleQtyOutcome> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return UNAVAILABLE;
  return updateBundleCartQuantity(ctx.tenantId, ctx.owner, bundleId, quantity);
}

export async function removeBundleCartItemAction(bundleId: string): Promise<{ removed: boolean }> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { removed: false };
  return removeBundleFromCartTouching(ctx.tenantId, ctx.owner, bundleId);
}
