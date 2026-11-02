"use server";

import { addToCart, type AddToCartOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { isProductStillConfigured } from "@/lib/dosage/storefront";

// Module 10.1 - Add to Cart from the calculator result. ALWAYS exactly 1 unit (the computed dose is
// guidance in liters/kg, never a unit count). Before the cart write, re-checks on the server that
// the product STILL has a dosage config and is live (a stale tab may hold a product whose config was
// removed); addToCart itself then re-validates stock/active/archived at click time.
export type DoseAddOutcome = AddToCartOutcome | { ok: false; error: "not_configured"; message: string };

export async function addDoseProductToCartAction(productId: unknown): Promise<DoseAddOutcome> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx || !ctx.owner) {
    return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  }
  if (typeof productId !== "string" || productId.length === 0 || productId.length > 64) {
    return { ok: false, error: "not_available", message: "That product is no longer available." };
  }
  if (!(await isProductStillConfigured(ctx.tenantId, productId))) {
    return { ok: false, error: "not_configured", message: "This product is no longer available in the dose calculator." };
  }
  return addToCart(ctx.tenantId, ctx.owner, productId, 1);
}
