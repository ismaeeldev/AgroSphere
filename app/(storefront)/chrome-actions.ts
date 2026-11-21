"use server";

import { headers } from "next/headers";
import { resolveStorefrontCartContext } from "@/lib/cart/cart-owner";
import { peekCart } from "@/lib/cart/cart";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getCatalogPage, parseCatalogQuery } from "@/lib/storefront/catalog";
import { limit } from "@/lib/rate-limit/limit";

// SF-C: server actions behind the navbar's mini-cart drawer and instant search. Tenant ALWAYS from the request host, owner from the session /
// guest cookie (same trust model as /cart/actions.ts); nothing here accepts a tenant or cart id from the client.

export type MiniCartLine = { productId: string; name: string; image: string; quantity: number; priceLabel: string };
export type MiniCartSnapshot = { ok: true; lines: MiniCartLine[]; count: number; subtotalLabel: string } | { ok: false };

export async function getMiniCartAction(): Promise<MiniCartSnapshot> {
  const ctx = await resolveStorefrontCartContext("action");
  if (!ctx?.owner) return { ok: false };
  const cart = await peekCart(ctx.tenantId, ctx.owner);
  if (!cart) return { ok: true, lines: [], count: 0, subtotalLabel: "" };
  return {
    ok: true,
    lines: cart.items.slice(0, 20).map((l) => ({ productId: l.productId, name: l.name, image: l.image, quantity: l.quantity, priceLabel: l.priceLabel })),
    count: cart.items.reduce((n, l) => n + l.quantity, 0),
    subtotalLabel: cart.subtotalLabel,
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
    const query = parseCatalogQuery({ q: term });
    const page = await getCatalogPage(resolved.tenant.tenantId, query);
    return page.products.slice(0, 5).map((p) => ({ id: p.id, name: p.name, priceLabel: p.priceLabel, image: p.image, categoryName: p.categoryName }));
  } catch {
    return [];
  }
}
