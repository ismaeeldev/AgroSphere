import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { ArrowUpRight, Leaf } from "lucide-react";
import Link from "next/link";
import type { HomeProduct } from "@/lib/storefront/home-catalog";
import { PremiumProductCard } from "./PremiumProductCard";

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
              <PremiumProductCard product={product} />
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
