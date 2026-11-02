"use server";

import { removeCartItem, updateCartItemQuantity, type UpdateQuantityOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";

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

export async function removeCartItemAction(productId: string): Promise<{ removed: boolean }> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { removed: false };
  return removeCartItem(ctx.tenantId, ctx.owner, productId);
}
