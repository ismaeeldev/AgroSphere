import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { ArrowUpRight, Leaf, Star } from "lucide-react";
import Link from "next/link";
import type { HomeProduct } from "@/lib/storefront/home-catalog";
import { SafeImg } from "./SafeImg";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// The tenant's LIVE Product rows (first four of the catalog, active and non-archived). The page
// omits this whole section when the tenant has none. Cards share one height, radius and spacing.
export function Products({ products }: { products: HomeProduct[] }) {
  return (
    <section id="products" className="section-padding relative overflow-hidden bg-gradient-to-b from-background via-muted to-background">
      <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -right-24 top-20 h-80 w-80 rounded-full bg-secondary/15 blur-3xl" />

      <Container className="relative z-10">
        <Reveal className="mx-auto mb-14 max-w-2xl text-center">
          <span className="mb-4 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary-foreground shadow-md">
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            Featured Formulas
          </span>
          <h2 className="mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem]">
            Premium Crop <span className="text-primary-ink">Medicines</span>
          </h2>
          <p className="text-base leading-relaxed text-muted-foreground md:text-lg">
            Highly effective, tested, and certified pesticides that ensure a healthier, more profitable harvest.
          </p>
        </Reveal>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((product, index) => (
            <Reveal key={product.id} delay={index * 0.06} className="h-full">
              <Link
                href={`/products/${product.id}`}
                className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border/60 bg-card shadow-[0_14px_36px_-26px_rgba(17,59,19,0.45)] outline-none transition-all duration-500 hover:-translate-y-2 hover:border-primary/40 hover:shadow-[0_32px_56px_-26px_rgba(17,59,19,0.55)] hover:ring-2 hover:ring-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <div className="relative aspect-[5/4] shrink-0 overflow-hidden bg-muted/50">
                  <span className="absolute left-4 top-4 z-20 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-primary-ink shadow-md backdrop-blur">
                    {product.categoryName}
                  </span>

                  {product.image ? (
                    <SafeImg
                      src={deliveryImageUrl(product.image, 360) ?? product.image}
                      decoding="async"
                      alt={product.name}
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-[900ms] ease-out group-hover:scale-110"
                      fallback={
                        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
                          <Leaf className="h-16 w-16 text-primary/35" aria-hidden="true" />
                        </div>
                      }
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
                      <Leaf className="h-16 w-16 text-primary/35" aria-hidden="true" />
                    </div>
                  )}

                  {product.rating && (
                    <span className="absolute right-4 top-4 z-20 flex items-center gap-1 rounded-full bg-primary-glass/80 px-2.5 py-1 text-xs font-bold text-white shadow-md backdrop-blur">
                      <Star size={12} fill="currentColor" className="text-accent" aria-hidden="true" />
                      {product.rating}
                    </span>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary-glass/55 via-transparent to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                  <div className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/35 to-transparent opacity-0 transition-all duration-[900ms] ease-out group-hover:left-[130%] group-hover:opacity-100" />
                  <span className="absolute inset-x-4 bottom-4 z-20 flex translate-y-3 items-center justify-center gap-1.5 rounded-full bg-white/95 py-2 text-xs font-semibold text-primary-ink opacity-0 shadow-lg backdrop-blur transition-all duration-500 group-hover:translate-y-0 group-hover:opacity-100">
                    View details
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="relative z-10 flex flex-1 flex-col p-6">
                  <div className="mb-2">
                    <h3 className="line-clamp-1 text-xl font-extrabold tracking-tight text-foreground transition-colors group-hover:text-primary-ink">{product.name}</h3>
                  </div>

                  <p className="mb-5 line-clamp-2 min-h-[2.5rem] text-sm leading-relaxed text-muted-foreground">{product.description}</p>

                  <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-4">
                    <span>
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Price</span>
                      <span className="text-2xl font-black tracking-tight text-foreground">{product.priceLabel}</span>
                    </span>
                    <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-md transition-all duration-300 group-hover:bg-primary-mid group-hover:shadow-lg">
                      View
                      <ArrowUpRight size={16} className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </Link>
            </Reveal>
          ))}
        </div>

        <div className="mt-12 text-center">
          <Link
            href="/products"
            className="group inline-flex h-12 items-center gap-2 rounded-full border border-primary/20 bg-white px-8 text-sm font-semibold text-primary-ink shadow-sm transition-all duration-300 hover:scale-[1.03] hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Browse the full catalog
            <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>
      </Container>
    </section>
  );
}
