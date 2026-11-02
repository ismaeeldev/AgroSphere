"use server";

import { headers } from "next/headers";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { checkBackInStockRateLimit } from "@/lib/back-in-stock-rate-limit";
import { createBackInStockRequest, type BackInStockResult } from "@/lib/storefront/product-actions";
import { addToCart, type AddToCartOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";

// Module 7.3 — the catalog/detail page's server actions. The tenant is ALWAYS the one resolved
// from this request's subdomain (proxy.ts's x-tenant-subdomain + Module 3.2's tenant record) —
// never a tenantId sent by the client — and a non-active (suspended/deleted) tenant is refused.
// The authoritative checks themselves live in lib/storefront/product-actions.ts.

/**
 * Add to Cart (Module 7.4: now a real, persisted write). lib/cart/cart.ts's addToCart re-verifies
 * the product server-side at click time (validateProductForCartTx — active, not archived, in
 * stock, this tenant's) and writes the CartItem in the SAME transaction, capped at stock. Keyed by
 * the logged-in customer, else the guest's anonymousId cookie.
 */
export async function addToCartAction(productId: string, quantity: number = 1): Promise<AddToCartOutcome> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx || !ctx.owner) {
    return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  }
  const result = await addToCart(ctx.tenantId, ctx.owner, productId, quantity);
  // The navbar badge is server-rendered (getCartItemCount); the caller router.refresh()es.
  return result;
}

/** Back-in-stock opt-in (SRS 3.14.8, Standard+ — plan re-verified server-side inside createBackInStockRequest). */
export async function requestBackInStockAction(input: { productId: string; email?: string }): Promise<BackInStockResult> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") {
    return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  }
  const { tenantId } = resolved.tenant;

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!(await checkBackInStockRateLimit(tenantId, ip))) {
    return { ok: false, error: "rate_limited", message: "Too many requests — please try again in a few minutes." };
  }

  // Only a session classified as THIS storefront's customer counts (never a staff/impersonation
  // session); everyone else is a guest and must give an email.
  const customer = await getStorefrontCustomer(tenantId);
  return createBackInStockRequest(tenantId, {
    productId: input?.productId,
    customerId: customer?.id ?? null,
    email: input?.email,
  });
}
