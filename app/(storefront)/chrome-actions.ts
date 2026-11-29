"use server";

import { headers } from "next/headers";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { peekCart } from "@/lib/cart/cart";
import { getCartBundleViews } from "@/lib/bundles/server";
import { formatPrice } from "@/lib/storefront/home-catalog";
import { miniCartSubtotalLabel } from "@/lib/cart/mini-cart-totals";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { suggestProductsLean } from "@/lib/storefront/catalog";
import { limit } from "@/lib/rate-limit/limit";

// SF-C: server actions behind the navbar's mini-cart drawer and instant search. Tenant ALWAYS from the request host, owner from the session /
// guest cookie (same trust model as /cart/actions.ts); nothing here accepts a tenant or cart id from the client.

// F-2122: bundle lines are listed too (kind "bundle": productId holds the bundle id) and their totals are added, so the drawer matches /cart.
export type MiniCartLine = { kind: "product" | "bundle"; productId: string; name: string; image: string; quantity: number; priceLabel: string };
export type MiniCartSnapshot = { ok: true; lines: MiniCartLine[]; count: number; subtotalLabel: string } | { ok: false };

export async function getMiniCartAction(): Promise<MiniCartSnapshot> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { ok: false };
  const cart = await peekCart(ctx.tenantId, ctx.owner);
  if (!cart) return { ok: true, lines: [], count: 0, subtotalLabel: "" };
  const bundles = await getCartBundleViews(ctx.tenantId, cart.id);
  const subtotalLabel = bundles.length === 0 ? cart.subtotalLabel : miniCartSubtotalLabel(cart.subtotal, cart.currency, bundles);
  const productLines: MiniCartLine[] = cart.items.map((l) => ({ kind: "product", productId: l.productId, name: l.name, image: l.image, quantity: l.quantity, priceLabel: l.priceLabel }));
  const bundleLines: MiniCartLine[] = bundles.map((b) => ({ kind: "bundle", productId: b.bundleId, name: b.name, image: b.image ?? "", quantity: b.quantity, priceLabel: formatPrice(b.unitPrice.toFixed(2), b.currency) }));
  return {
    ok: true,
    lines: [...productLines, ...bundleLines].slice(0, 20),
    count: cart.items.reduce((n, l) => n + l.quantity, 0) + bundles.reduce((n, b) => n + b.quantity, 0),
    subtotalLabel,
  };
}

export type SuggestProduct = { id: string; name: string; priceLabel: string; image: string | null; categoryName: string };

/** Up to 5 matching products for the instant-search dialog (same query + typo tolerance as /products). Never throws. */
export async function suggestProductsAction(q: string): Promise<SuggestProduct[]> {
  try {
    const term = typeof q === "string" ? q.trim().slice(0, 60) : "";
    if (term.length < 2) return [];
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind !== "active") return [];
    const ip = ((await headers()).get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
    const rl = await limit({ prefix: "ratelimit:storefront-suggest", key: `${resolved.tenant.tenantId}:${ip}`, limit: 60, windowSec: 60, onError: "memory", logTag: "storefront-suggest" });
    if (!rl.success) return [];
    // F-2180: a lean suggest query (one statement), not the full catalog page with counts, facets and the fuzzy pool.
    return await suggestProductsLean(resolved.tenant.tenantId, term);
  } catch {
    return [];
  }
}
