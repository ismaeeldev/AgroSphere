"use client";

import React from "react";
import { Leaf, Lightbulb, Loader2, Plus } from "lucide-react";
import { useCart } from "@/context/CartContext";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Module 7.4: markup preserved; the data source changed from the static data/products.ts mock to
// the tenant's REAL catalog (lib/cart/cart.ts getCartRecommendations, read on the server by the
// /cart page — visible, in-stock, not already in the cart), and "+" now adds through the
// persisted-cart server action (useCart().addToCart).

export type CartRecommendation = { id: string; name: string; image: string; priceLabel: string };

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function RecommendationStrip({ recommendations }: { recommendations: CartRecommendation[] }) {
  const { cart, addToCart, pendingIds } = useCart();

  const cartIds = new Set(cart.map((c) => c.id));
  const visible = recommendations.filter((p) => !cartIds.has(p.id)).slice(0, 2);

  if (visible.length === 0) return null;

  return (
    <div className="mt-8 flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent/20 text-accent-foreground" aria-hidden="true"><Lightbulb className="size-[18px]" /></span>
        <h3 className="text-lg font-bold text-foreground">You may also need</h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {visible.map((product) => {
          const busy = pendingIds.has(product.id);
          return (
            <div key={product.id} className="flex items-center gap-3 p-3 rounded-2xl bg-card/70 border border-border hover:bg-card hover:shadow-md hover:border-[color:var(--secondary)]/30 transition-all group">
              <div className="relative w-16 h-16 rounded-xl bg-muted overflow-hidden flex items-center justify-center p-1 shrink-0 border border-foreground/5">
                {product.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote tenant image, no next.config remotePatterns (same as 7.3's ProductCard)
                  <img src={deliveryImageUrl(product.image, 56) ?? product.image} alt="" width={50} height={50} loading="lazy" className="object-contain mix-blend-multiply max-h-14" />
                ) : (
                  <Leaf className="w-7 h-7 text-[color:var(--secondary)]/40" aria-hidden="true" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-bold text-foreground truncate">{product.name}</h4>
                <p className="text-xs text-primary-ink font-black mt-0.5">{product.priceLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => addToCart(product.id)}
                disabled={busy}
                aria-busy={busy}
                aria-label={`Add ${product.name} to cart`}
                className={`w-10 h-10 max-md:min-h-11 max-md:min-w-11 rounded-full bg-muted border border-border flex items-center justify-center text-muted-foreground group-hover:bg-[color:var(--secondary)] group-hover:border-[color:var(--secondary)] group-hover:text-secondary-foreground transition-colors shrink-0 shadow-sm disabled:opacity-70 ${FOCUS_RING}`}
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
