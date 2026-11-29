"use server";

import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { checkCustomerRateLimit } from "@/lib/wishlist/rate-limit";
import { toggleWishlist, listWishlist, type WishlistResult } from "@/lib/wishlist";
import { cancelStockWatch } from "@/lib/stock-watch/stock-watch";
import { createBackInStockRequest, type BackInStockResult } from "@/lib/storefront/product-actions";
import { getCompareSnapshot, type CatalogProduct } from "@/lib/storefront/catalog";
import { addToCart, type AddToCartOutcome } from "@/lib/cart/cart";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { limit } from "@/lib/rate-limit/limit";
import { headers } from "next/headers";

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
  // F-2129: per-IP throttle (a script cannot create unlimited guest carts / hammer the DB). 120 adds a minute is far above any real shopper.
  const ip = ((await headers()).get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  const rl = await limit({ prefix: "ratelimit:storefront-cart-add", key: `${ctx.tenantId}:${ip}`, limit: 120, windowSec: 60, onError: "memory", logTag: "storefront-cart-add" });
  if (!rl.success) return { ok: false, error: "invalid_quantity", message: "Too many requests - please wait a minute and try again." };
  const result = await addToCart(ctx.tenantId, ctx.owner, productId, quantity);
  // The navbar badge is server-rendered (getCartItemCount); the caller router.refresh()es.
  return result;
}

type GateFail = { ok: false; error: "sign_in_required" | "rate_limited"; message: string };

async function customerOrNull() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const customer = await getStorefrontCustomer(resolved.tenant.tenantId);
  return { tenantId: resolved.tenant.tenantId, customer };
}

/** Back-in-stock opt-in (SRS 3.14.8, Standard+, account-only; plan re-verified inside requestStockWatch). */
export async function requestBackInStockAction(input: { productId: string }): Promise<BackInStockResult | GateFail> {
  const ctx = await customerOrNull();
  if (!ctx) return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  if (!ctx.customer) return { ok: false, error: "sign_in_required", message: "Sign in to get back-in-stock alerts." };
  const rl = await checkCustomerRateLimit("stock-watch", ctx.customer.id);
  if (!rl.allowed) return { ok: false, error: "rate_limited", message: "Too many requests - please try again in a minute." };
  return createBackInStockRequest(ctx.tenantId, { productId: input?.productId, customerId: ctx.customer.id });
}

export async function cancelBackInStockAction(input: { productId: string }): Promise<{ ok: boolean; message?: string } | GateFail> {
  const ctx = await customerOrNull();
  if (!ctx?.customer) return { ok: false, error: "sign_in_required", message: "Sign in to manage alerts." };
  const rl = await checkCustomerRateLimit("stock-watch", ctx.customer.id);
  if (!rl.allowed) return { ok: false, error: "rate_limited", message: "Too many requests - please try again in a minute." };
  const r = await cancelStockWatch(ctx.tenantId, ctx.customer.id, input?.productId);
  return { ok: r.ok };
}

/** Wishlist toggle (every plan). `desired` makes the last click win even if requests resolve out of order. */
export async function toggleWishlistAction(input: { productId: string; desired?: boolean }): Promise<WishlistResult | GateFail> {
  const ctx = await customerOrNull();
  if (!ctx) return { ok: false, error: "not_available", message: "This store is currently unavailable." };
  if (!ctx.customer) return { ok: false, error: "sign_in_required", message: "Sign in to save items to your wishlist." };
  const rl = await checkCustomerRateLimit("wishlist", ctx.customer.id);
  if (!rl.allowed) return { ok: false, error: "rate_limited", message: "Too many requests - please try again in a minute." };
  return toggleWishlist(ctx.tenantId, ctx.customer.id, input?.productId, input?.desired);
}

/** Profile Wishlist tab pagination (cursor). Own rows only. */
export async function listWishlistAction(input: { cursor?: string | null }) {
  const ctx = await customerOrNull();
  if (!ctx?.customer) return { ok: false as const, message: "Sign in to view your wishlist." };
  return { ok: true as const, page: await listWishlist(ctx.tenantId, ctx.customer.id, { cursor: input?.cursor }) };
}

/** Compare tray: current price/stock/rating for the products a visitor picked (read-only, tenant from the request host). */
export async function compareSnapshotAction(ids: string[]): Promise<CatalogProduct[]> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active" || !Array.isArray(ids)) return [];
  return getCompareSnapshot(resolved.tenant.tenantId, ids.slice(0, 3));
}
