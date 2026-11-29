"use client";
import { productPath } from "@/lib/product-slug";

import Link from "next/link";
import { ArrowUpRight, Leaf, ShieldAlert, Star } from "lucide-react";
import type { CatalogProduct } from "@/lib/storefront/catalog";
import { AddToCartButton } from "./AddToCartButton";
import { WishlistButton } from "./WishlistButton";
import { CompareToggle } from "./Compare";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { SafeImg } from "@/components/storefront/sections/SafeImg";

// Module 7.3 — the catalog product card, relocated from the pre-migration /products page's inline
// grid markup (same layout, badge, glow and CTA treatment), now fed a live tenant Product. Used by
// the /products grid and the detail page's related-products row.
//
// Structure note: the original wrapped the WHOLE card in a <Link> with the Add button inside it — a
// <button> nested in an <a> is invalid HTML and confuses screen readers. The image and the title are
// now two links to the same URL (the image link is removed from the tab order / a11y tree so each
// card has ONE focusable link), with the wishlist + add-to-cart buttons as siblings, not children.

// Round bite out of the photo corner (same mask as the home page card).
const NOTCH = "[mask-image:radial-gradient(circle_31px_at_calc(100%-34px)_calc(100%-4px),transparent_30px,#000_31px)] [-webkit-mask-image:radial-gradient(circle_31px_at_calc(100%-34px)_calc(100%-4px),transparent_30px,#000_31px)]";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function ProductCard({ product, initialSaved = false, priority = false }: { product: CatalogProduct; initialSaved?: boolean; /** First-row cards: load eagerly with high priority (they are the LCP candidates). */ priority?: boolean }) {
  const href = productPath(product.id, product.name);
  const outOfStock = product.stock <= 0;

  return (
    <article className="group relative flex h-full flex-col rounded-[28px] border border-border/50 bg-card p-3 shadow-[0_18px_40px_-26px_rgba(15,42,20,0.5)] transition-[translate,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1.5 hover:shadow-[0_30px_56px_-26px_rgba(15,42,20,0.6)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      {/* Photo: rounded, with a round notch cut from the bottom-right corner (a CSS mask, so it is identical on any picture) that holds the open button. */}
      <div className="relative aspect-[5/4] flex-shrink-0">
        <div className={`absolute inset-0 overflow-hidden rounded-[22px] ${NOTCH}`}>
          <div className={`relative size-full ${product.image ? "sf-img-ph" : "bg-muted/40"}`}>
          <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
            {product.image ? (
              // F-2178: SafeImg swaps in the leaf placeholder when the image fails to load (no broken-image icon in the grid).
              <SafeImg
                fallback={<Leaf className="size-14 text-muted-foreground/30" aria-hidden="true" />}
                src={deliveryImageUrl(product.image, 360) ?? product.image}
                alt=""
                srcSet={`${deliveryImageUrl(product.image, 192) ?? product.image} 384w, ${deliveryImageUrl(product.image, 320) ?? product.image} 640w, ${deliveryImageUrl(product.image, 375) ?? product.image} 750w`}
                sizes="(min-width: 1280px) 25vw, (min-width: 640px) 33vw, 100vw"
                loading={priority ? "eager" : "lazy"}
                fetchPriority={priority ? "high" : "auto"}
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.08] motion-reduce:transition-none"
              />
            ) : (
              <Leaf className="size-14 text-muted-foreground/30" aria-hidden="true" />
            )}
          </Link>
          </div>
        </div>

        <div title={product.categoryName} className="pointer-events-none absolute left-3.5 top-3.5 z-10 max-w-[calc(100%-6.5rem)] truncate rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold text-primary-ink shadow-sm backdrop-blur">
          {product.categoryName}
        </div>

        {product.lowStock && (
          <div className="pointer-events-none absolute bottom-3 left-3.5 z-10 rounded-full bg-warning px-2.5 py-0.5 text-[11px] font-bold text-foreground shadow-sm">Only {product.stock} left</div>
        )}
        {product.regulatoryClass === "restricted_use" && (
          <div className={`pointer-events-none absolute left-3.5 z-10 inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/25 px-2.5 py-0.5 text-[11px] font-semibold text-foreground backdrop-blur ${product.lowStock ? "bottom-11" : "bottom-3"}`}>
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            Restricted use
          </div>
        )}

        {/* wishlist + compare, top right */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
          <WishlistButton productId={product.id} productName={product.name} initialSaved={initialSaved} />
          <CompareToggle product={product} compact />
        </div>

        <Link href={href} aria-label={`Open ${product.name}`} tabIndex={-1} className="absolute -bottom-[19px] right-[11px] z-20 flex size-[46px] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md outline-none transition-[translate,background-color] duration-300 hover:-translate-y-0.5 hover:bg-primary-mid focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowUpRight className="size-5" aria-hidden="true" />
        </Link>
      </div>

      <div className="flex flex-grow flex-col px-3 pb-3 pt-4">
        {product.rating && (
          <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Star className="size-4 fill-accent text-accent" aria-hidden="true" />
            <span className="tabular-nums">
              <span className="sr-only">Rated </span>
              {product.rating}
            </span>
          </p>
        )}
        <h3 className="mt-2 line-clamp-1 font-heading text-xl font-extrabold leading-snug tracking-tight text-foreground" title={product.name}>
          <Link href={href} className={`block rounded-sm transition-colors hover:text-primary-ink ${FOCUS_RING}`}>
            {product.name}
          </Link>
        </h3>
        <p className="mb-4 mt-1.5 line-clamp-2 min-h-10 text-sm leading-relaxed text-muted-foreground">{product.description}</p>

        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 pt-4">
          <span className="text-2xl font-black tabular-nums leading-none tracking-tight text-foreground">{product.priceLabel}</span>
          {outOfStock ? (
            <span className="inline-flex h-10 items-center rounded-full bg-muted px-4 text-xs font-medium text-muted-foreground">Out of stock</span>
          ) : product.purchasable ? (
            <AddToCartButton productId={product.id} productName={product.name} />
          ) : (
            <span className="inline-flex h-10 items-center rounded-full bg-warning/20 px-4 text-xs font-medium text-foreground">Unavailable</span>
          )}
        </div>
      </div>
    </article>
  );
}
