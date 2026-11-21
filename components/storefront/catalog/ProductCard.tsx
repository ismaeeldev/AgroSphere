"use client";

import Link from "next/link";
import { Leaf, ShieldAlert, Star } from "lucide-react";
import type { CatalogProduct } from "@/lib/storefront/catalog";
import { AddToCartButton } from "./AddToCartButton";
import { WishlistButton } from "./WishlistButton";
import { CompareToggle } from "./Compare";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Module 7.3 — the catalog product card, relocated from the pre-migration /products page's inline
// grid markup (same layout, badge, glow and CTA treatment), now fed a live tenant Product. Used by
// the /products grid and the detail page's related-products row.
//
// Structure note: the original wrapped the WHOLE card in a <Link> with the Add button inside it — a
// <button> nested in an <a> is invalid HTML and confuses screen readers. The image and the title are
// now two links to the same URL (the image link is removed from the tab order / a11y tree so each
// card has ONE focusable link), with the wishlist + add-to-cart buttons as siblings, not children.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function ProductCard({ product, initialSaved = false, priority = false }: { product: CatalogProduct; initialSaved?: boolean; /** First-row cards: load eagerly with high priority (they are the LCP candidates). */ priority?: boolean }) {
  const href = `/products/${product.id}`;
  const outOfStock = product.stock <= 0;

  return (
    <div className="group relative rounded-2xl overflow-hidden h-full border border-border/80 bg-card flex flex-col shadow-xs hover:shadow-xl hover:shadow-primary/5 transition-all duration-300">
      {/* Background Glow */}
      <div className="absolute inset-0 bg-gradient-to-br from-secondary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 rounded-2xl pointer-events-none" />

      {/* Image Box */}
      <div className={`relative aspect-[4/3] flex-shrink-0 overflow-hidden ${product.image ? "sf-img-ph" : "bg-muted/40"}`}>
        <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
          {product.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary) and next.config has no remotePatterns
            <img
              src={deliveryImageUrl(product.image, 360) ?? product.image}
              alt=""
              srcSet={`${deliveryImageUrl(product.image, 192) ?? product.image} 384w, ${deliveryImageUrl(product.image, 320) ?? product.image} 640w, ${deliveryImageUrl(product.image, 375) ?? product.image} 750w`}
              sizes="(min-width: 1280px) 25vw, (min-width: 640px) 33vw, 100vw"
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : "auto"}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
            />
          ) : (
            <Leaf className="size-14 text-muted-foreground/30" aria-hidden="true" />
          )}
        </Link>

        {/* Floating Badge */}
        <div title={product.categoryName} className="absolute top-3 left-3 max-w-[calc(100%-5.5rem)] truncate bg-primary text-primary-foreground text-[11px] px-2.5 py-0.5 rounded-full shadow-sm z-10 font-bold tracking-wider uppercase pointer-events-none">
          {product.categoryName}
        </div>

        {product.lowStock && (
          <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-full bg-warning px-2.5 py-0.5 text-[11px] font-bold text-foreground shadow-sm">
            Only {product.stock} left
          </div>
        )}

        {product.regulatoryClass === "restricted_use" && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/20 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            Restricted use
          </div>
        )}

        {/* SRS 3.14.5 wishlist stub — every plan tier, no gate (see WishlistButton). */}
        <WishlistButton productId={product.id} productName={product.name} initialSaved={initialSaved} className="absolute top-3 right-3" />
      </div>

      {/* Content Box */}
      <div className="relative z-10 flex-grow flex flex-col p-5 bg-card border-t border-border/50">
        {/* Top Row */}
        <div className="flex justify-between items-start gap-2 mb-2">
          <h3 className="font-heading text-base font-semibold text-foreground line-clamp-1" title={product.name}>
            <Link href={href} className={`block -my-3 rounded-sm py-3 hover:text-primary-ink transition-colors ${FOCUS_RING}`}>
              {product.name}
            </Link>
          </h3>

          {product.rating && (
            <div className="flex shrink-0 items-center gap-1 rounded-md bg-accent/15 px-2 py-0.5 text-accent-foreground">
              <Star className="size-3 fill-accent text-accent" aria-hidden="true" />
              <span className="text-xs font-bold font-mono">
                <span className="sr-only">Rated </span>
                {product.rating}
              </span>
            </div>
          )}
        </div>

        {/* Description */}
        <p className="text-xs text-muted-foreground mb-4 line-clamp-2 min-h-10 leading-relaxed flex-grow">{product.description}</p>

        {/* Low-stock scarcity cue */}

        <CompareToggle product={product} />

        {/* Bottom Row */}
        <div className="flex items-center justify-between gap-2 mt-auto pt-2 border-t border-border/40">
          <span className="text-lg font-bold font-mono tracking-tight text-foreground">{product.priceLabel}</span>

          {/* CTA */}
          {outOfStock ? (
            <span className="inline-flex items-center h-8 px-3 rounded-full bg-muted text-muted-foreground text-xs font-medium">
              Out of stock
            </span>
          ) : product.purchasable ? (
            <AddToCartButton productId={product.id} productName={product.name} />
          ) : (
            <span className="inline-flex items-center h-8 px-3 rounded-full bg-warning/20 text-foreground text-xs font-medium">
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
