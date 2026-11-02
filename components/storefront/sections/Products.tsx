"use client";

import { motion } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { Badge } from "@/components/ui/badge";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { Leaf, ShoppingCart, Star } from "lucide-react";
import Link from "next/link";
import type { HomeProduct } from "@/lib/storefront/home-catalog";

// Module 7.2 — the tenant's LIVE Product rows (Module 6.4), selected server-side by
// lib/storefront/home-catalog.ts with the original component's own rule (the first four products
// of the catalog — `PRODUCTS.slice(0, 4)`), now restricted to active, non-archived products. The
// page omits this whole section when the tenant has none.
//
// The original faked a 1.5s network delay to demo its skeletons; the data now arrives with the
// server-rendered HTML, so that artificial delay (and the pop-in it caused) is gone.
export function Products({ products }: { products: HomeProduct[] }) {
  const { ref, controls, variants } = useScrollReveal();

  return (
    <section id="products" className="section-padding relative scroll-mt-24 bg-card">
      {/* Decorative background element */}
      <div className="absolute top-0 right-0 w-1/3 h-1/2 bg-gradient-to-l from-primary/5 to-transparent pointer-events-none rounded-bl-full" />

      <Container className="relative z-10">
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          <Badge className="mb-4 border-none bg-secondary px-4 py-1.5 text-sm font-semibold uppercase tracking-wide text-secondary-foreground hover:bg-secondary/90">Featured Formulas</Badge>
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            Premium Crop <span className="text-secondary">Medicines</span>
          </h2>
          <p className="text-lg text-foreground/70">
            Highly effective, tested, and certified pesticides that ensure a healthier, more profitable harvest.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {products.map((product, index) => (
            <motion.div
              key={product.id}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
              whileHover={{ y: -4 }}
              className="h-full"
            >
              <Link
                href={`/products/${product.id}`}
                className="block h-full rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <div className="group relative rounded-2xl overflow-hidden cursor-pointer h-full border border-border/50 bg-card flex flex-col">

                  {/* Background Glow */}
                  <div className="absolute inset-0 bg-gradient-to-br from-secondary/15 to-secondary/10 rounded-2xl" />

                  {/* Product Image */}
                  <div className="relative h-64 flex-shrink-0 flex items-center justify-center overflow-hidden">
                    {/* Floating Badge */}
                    <div className="absolute top-4 left-4 bg-primary text-primary-foreground text-xs px-3 py-1 rounded-full shadow z-20 font-medium">
                      {product.categoryName}
                    </div>

                    {product.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary) and next.config has no remotePatterns
                      <img
                        src={product.image}
                        alt={product.name}
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                      />
                    ) : (
                      <Leaf className="relative w-20 h-20 text-primary/30" aria-hidden="true" />
                    )}
                  </div>

                  {/* Floating Glass Panel */}
                  <div className="relative -mt-16 mx-4 mb-4 z-10 flex-grow flex flex-col">
                    <div className="backdrop-blur-xl bg-white/70 border border-white/40 shadow-xl rounded-2xl p-5 transition-all duration-300 group-hover:shadow-2xl flex-grow flex flex-col">

                      {/* Top Row */}
                      <div className="flex justify-between items-start mb-2">
                        <h3 className="text-lg font-bold text-foreground">
                          {product.name}
                        </h3>

                        {product.rating && (
                          <div className="flex items-center gap-1 text-yellow-500">
                            <Star size={14} fill="currentColor" aria-hidden="true" />
                            <span className="text-xs font-semibold text-foreground">
                              {product.rating}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Description */}
                      <p className="mb-4 line-clamp-2 text-xs text-muted-foreground">
                        {product.description}
                      </p>

                      {/* Bottom Row */}
                      <div className="flex items-center justify-between mt-auto">
                        <span className="text-xl font-extrabold text-foreground">
                          {product.priceLabel}
                        </span>

                        {/* Premium CTA (decorative — the whole card is the link; real add-to-cart is Module 7.3/7.4) */}
                        <span
                          aria-hidden="true"
                          className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground shadow-sm transition-colors group-hover:bg-primary/90"
                        >
                          <ShoppingCart size={16} />
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Hover Glow Border */}
                  <div className="absolute inset-0 rounded-2xl ring-1 ring-transparent group-hover:ring-secondary/40 transition-all duration-300" />
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      </Container>
    </section>
  );
}
