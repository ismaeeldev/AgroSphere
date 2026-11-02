"use client";

import Link from "next/link";
import { Leaf, ShieldAlert, Star } from "lucide-react";
import type { CatalogProduct } from "@/lib/storefront/catalog";
import { AddToCartButton } from "./AddToCartButton";
import { WishlistButton } from "./WishlistButton";

// Module 7.3 — the catalog product card, relocated from the pre-migration /products page's inline
// grid markup (same layout, badge, glow and CTA treatment), now fed a live tenant Product. Used by
// the /products grid and the detail page's related-products row.
//
// Structure note: the original wrapped the WHOLE card in a <Link> with the Add button inside it — a
// <button> nested in an <a> is invalid HTML and confuses screen readers. The image and the title are
// now two links to the same URL (the image link is removed from the tab order / a11y tree so each
// card has ONE focusable link), with the wishlist + add-to-cart buttons as siblings, not children.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function ProductCard({ product }: { product: CatalogProduct }) {
  const href = `/products/${product.id}`;
  const outOfStock = product.stock <= 0;

  return (
    <div className="group relative rounded-2xl overflow-hidden h-full border border-border/80 bg-card flex flex-col shadow-xs hover:shadow-xl hover:shadow-primary/5 transition-all duration-300">
      {/* Background Glow */}
      <div className="absolute inset-0 bg-gradient-to-br from-secondary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-2xl pointer-events-none" />

      {/* Image Box */}
      <div className="relative h-48 flex-shrink-0 overflow-hidden bg-muted/40">
        <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
          {product.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary) and next.config has no remotePatterns
            <img
              src={product.image}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
            />
          ) : (
            <Leaf className="size-14 text-muted-foreground/30" aria-hidden="true" />
          )}
        </Link>

        {/* Floating Badge */}
        <div className="absolute top-3 left-3 bg-primary text-primary-foreground text-[11px] px-2.5 py-0.5 rounded-full shadow-sm z-10 font-bold tracking-wider uppercase pointer-events-none">
          {product.categoryName}
        </div>

        {product.regulatoryClass === "restricted_use" && (
          <div className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 pointer-events-none">
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            Restricted use
          </div>
        )}

        {/* SRS 3.14.5 wishlist stub — every plan tier, no gate (see WishlistButton). */}
        <WishlistButton productId={product.id} productName={product.name} className="absolute top-3 right-3" />
      </div>

      {/* Content Box */}
      <div className="relative z-10 flex-grow flex flex-col p-5 bg-card border-t border-border/50">
        {/* Top Row */}
        <div className="flex justify-between items-start gap-2 mb-2">
          <h3 className="font-heading text-base font-semibold text-foreground line-clamp-1" title={product.name}>
            <Link href={href} className={`rounded-sm hover:text-primary transition-colors ${FOCUS_RING}`}>
              {product.name}
            </Link>
          </h3>

          {product.rating && (
            <div className="flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 rounded-md text-amber-600 dark:text-amber-400 shrink-0">
              <Star className="size-3 fill-amber-500 text-amber-500" aria-hidden="true" />
              <span className="text-xs font-bold font-mono">
                <span className="sr-only">Rated </span>
                {product.rating}
              </span>
            </div>
          )}
        </div>

        {/* Description */}
        <p className="text-xs text-muted-foreground mb-4 line-clamp-2 leading-relaxed flex-grow">{product.description}</p>

        {/* Low-stock scarcity cue */}
        {product.lowStock && (
          <p className="mb-3 text-xs font-semibold text-amber-700 dark:text-amber-400">Only {product.stock} left</p>
        )}

        {/* Bottom Row */}
        <div className="flex items-center justify-between gap-2 mt-auto pt-2 border-t border-border/40">
          <span className="text-lg font-bold font-mono tracking-tight text-foreground">{product.priceLabel}</span>

          {/* CTA */}
          {outOfStock ? (
            <span className="inline-flex items-center h-8 px-3 rounded-full bg-muted text-muted-foreground text-xs font-medium">
              Out of stock
            </span>
          ) : product.purchasable ? (
            <AddToCartButton productId={product.id} />
          ) : (
            <span className="inline-flex items-center h-8 px-3 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium">
              Unavailable
            </span>
          )}
        </div>
      </div>

      {/* Hover Glow Border */}
      <div className="absolute inset-0 rounded-2xl ring-1 ring-border group-hover:ring-2 group-hover:ring-primary/40 transition-all duration-300 pointer-events-none" />
    </div>
  );
}
