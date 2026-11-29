import Link from "next/link";
import { ArrowUpRight, Leaf, Star } from "lucide-react";
import { productPath } from "@/lib/product-slug";
import type { HomeProduct } from "@/lib/storefront/home-catalog";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { WishlistButton } from "@/components/storefront/catalog/WishlistButton";
import { AddToCartButton } from "@/components/storefront/catalog/AddToCartButton";
import { SafeImg } from "./SafeImg";

// Landing-page product card (home "Premium Crop Medicines" only; the catalog keeps its own card).
// Design: a rounded photo with the category pill top-left and a heart top-right; a round cut-out in the photo's bottom-right corner holds a green
// "open" arrow button; below it the rating, name, two-line description, a hairline, then the price and Add to Cart.
// The notch is a CSS mask (a circle subtracted from the photo), so it is the same on ANY image: nothing about it depends on the picture's content.

const NOTCH = "[mask-image:radial-gradient(circle_31px_at_calc(100%-34px)_calc(100%-4px),transparent_30px,#000_31px)] [-webkit-mask-image:radial-gradient(circle_31px_at_calc(100%-34px)_calc(100%-4px),transparent_30px,#000_31px)]";

export function PremiumProductCard({ product }: { product: HomeProduct }) {
  const href = productPath(product.id, product.name);
  const fallback = (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
      <Leaf className="size-16 text-primary/35" aria-hidden="true" />
    </div>
  );
  return (
    <article className="group relative flex h-full flex-col rounded-[28px] border border-border/50 bg-card p-3 shadow-[0_22px_48px_-26px_rgba(15,42,20,0.5)] transition-[translate,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-2 hover:shadow-[0_34px_60px_-26px_rgba(15,42,20,0.6)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="relative aspect-[5/4] shrink-0">
        <div className={`absolute inset-0 overflow-hidden rounded-[22px] bg-muted/50 ${NOTCH}`}>
          {product.image ? (
            <SafeImg
              src={deliveryImageUrl(product.image, 420) ?? product.image}
              decoding="async"
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover transition-transform duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110 motion-reduce:transition-none"
              fallback={fallback}
            />
          ) : (
            fallback
          )}
        </div>
        <span className="pointer-events-none absolute left-3.5 top-3.5 z-10 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-bold text-primary-ink shadow-sm backdrop-blur">{product.categoryName}</span>
        <WishlistButton productId={product.id} productName={product.name} className="!absolute right-3 top-3 z-20 !size-10" />
        <Link
          href={href}
          aria-label={`Open ${product.name}`}
          tabIndex={-1}
          className="absolute -bottom-[19px] right-[11px] z-20 flex size-[46px] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md outline-none transition-[translate,background-color] duration-300 hover:-translate-y-0.5 hover:bg-primary-mid focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowUpRight className="size-5" aria-hidden="true" />
        </Link>
      </div>

      <div className="flex flex-1 flex-col px-3 pb-3 pt-4">
        {product.rating && (
          <p className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Star size={15} fill="currentColor" className="text-accent" aria-hidden="true" />
            {product.rating}
          </p>
        )}
        <h3 className="mt-2 line-clamp-1 text-[1.4rem] font-extrabold tracking-tight text-foreground">
          <Link href={href} className="rounded-sm outline-none after:absolute after:inset-0 after:z-0 after:content-[''] hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">
            {product.name}
          </Link>
        </h3>
        <p className="mb-4 mt-1.5 line-clamp-2 min-h-[3.1rem] text-[0.9375rem] leading-relaxed text-muted-foreground">{product.description}</p>

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-4">
          <span className="text-[1.7rem] font-black leading-none tracking-tight text-foreground">{product.priceLabel}</span>
          <AddToCartButton productId={product.id} productName={product.name} className="relative z-10" />
        </div>
      </div>
    </article>
  );
}
