"use client";

import { motion, useScroll, useSpring } from "framer-motion";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { ChevronLeft, Star, ShieldCheck, ShieldAlert, TrendingUp, CheckCircle, Leaf, ExternalLink, FileText } from "lucide-react";
import type { CatalogProduct, StorefrontProductDetail } from "@/lib/storefront/catalog";
import { AddToCartButton } from "@/components/storefront/catalog/AddToCartButton";
import { BackInStockButton } from "@/components/storefront/catalog/BackInStockButton";
import { WishlistButton } from "@/components/storefront/catalog/WishlistButton";
import { VolumePricingTable, type VolumeTierRow } from "@/components/storefront/catalog/VolumePricingTable";
import { ProductCard } from "@/components/storefront/catalog/ProductCard";

// Module 7.3 (SRS 4.3.2) — product detail presentation. Receives everything as props from the
// Server Component (app/(storefront)/products/[id]/page.tsx); it fetches NOTHING itself. Visual
// sections are the pre-migration page's (hero, problem→solution, benefits, usage timeline), now
// bound to the live Product. Changes vs. the original:
//  - Restricted-use products show the approved label document link directly under the marketing
//    description, at the same visual weight (SRS 4.3.2 / 5.14 — never collapsed or tabbed away).
//  - The "Protect My Crops" CTAs (previously inert) are the real Add to Cart, or — at stock 0 —
//    the Standard+ "Notify when back in stock" opt-in.
//  - The hardcoded demo reviews ("Ali Khan", "Ahmed Raza" on EVERY product) and the local-only
//    review form were removed: fabricated reviews must not appear on a real tenant's store. Real
//    reviews are SRS 3.3.3a's module (see the marker below).
//  - A related-products row (same category, this tenant only) was added.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export default function ProductDetailsClient({
  product,
  related,
  backInStockEnabled,
  isCustomer,
  volumeTiers = [],
  basePrice = 0,
}: {
  product: StorefrontProductDetail;
  related: CatalogProduct[];
  backInStockEnabled: boolean;
  isCustomer: boolean;
  volumeTiers?: VolumeTierRow[];
  basePrice?: number;
}) {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 100,
    damping: 30,
    restDelta: 0.001,
  });

  const outOfStock = product.stock <= 0;
  const isRestricted = product.regulatoryClass === "restricted_use";
  const heroImage = product.images[0] ?? null;
  // A restricted_use product with no usable label on file is not sellable (the add-to-cart action
  // refuses it too) — show the notice in the label callout, no purchase CTA.
  const purchasable = product.purchasable;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className={`min-h-screen bg-muted relative ${outOfStock || !purchasable ?"pb-12":"pb-24 md:pb-12"}`}
    >
      {/* Scroll Progress Indicator */}
      <motion.div style={{ scaleX }} className="fixed top-0 left-0 right-0 h-1 bg-[color:var(--secondary)] origin-left z-50" aria-hidden="true" />

      {/* 1. HERO SECTION */}
      <section className="relative pt-28 pb-20 overflow-hidden bg-card">
        {/* Radial background effect */}
        <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(circle at 30% 40%, color-mix(in srgb, var(--secondary) 15%, transparent), transparent 60%)" }} />

        <Container className="relative z-10">
          <Link href="/products" className={`inline-flex items-center gap-2 text-muted-foreground hover:text-[color:var(--primary)] font-medium transition-colors mb-8 group rounded ${FOCUS_RING}`}>
            <ChevronLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" aria-hidden="true" />
            Back to Products
          </Link>

          <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
            {/* Left Content */}
            <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }}>
              <div className="flex flex-wrap items-center gap-2 mb-6">
                <div className="inline-block px-4 py-1.5 rounded-full bg-[color:var(--secondary)]/10 text-[color:var(--primary)] text-sm font-bold tracking-wider uppercase border border-[color:var(--secondary)]/30 shadow-sm">
                  {product.categoryName}
                </div>
                {isRestricted && (
                  <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-amber-50 text-amber-900 text-sm font-bold tracking-wider uppercase border border-amber-300">
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    Restricted use
                  </div>
                )}
              </div>
              <div className="flex items-start justify-between gap-4 mb-4">
                <h1 className="text-4xl md:text-6xl font-extrabold text-[color:var(--primary)] tracking-tight leading-tight">{product.name}</h1>
                {/* SRS 3.14.5 wishlist stub — every plan tier, no gate. */}
                <WishlistButton productId={product.id} productName={product.name} className="mt-2 flex-shrink-0" />
              </div>
              <p className="text-xl md:text-2xl text-muted-foreground mb-6 font-light">{product.description}</p>

              {/* RESTRICTED-USE LABEL (SRS 4.3.2 / 5.14) — directly adjacent to the description and
                  at the same visual weight; never collapsed, tabbed or below the fold of the hero. */}
              {isRestricted && (
                <div className="mb-8 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5">
                  <p className="flex items-center gap-2 text-lg font-bold text-amber-950">
                    <ShieldAlert className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
                    Restricted-use product
                  </p>
                  <p className="mt-1 text-base text-amber-950/80">
                    Read the approved label for dosage, safety and handling instructions before you buy or apply this product.
                  </p>
                  {product.approvedLabelUrl ? (
                    <a
                      href={product.approvedLabelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mt-4 inline-flex items-center gap-2 h-12 px-5 rounded-full bg-amber-900 text-white text-base font-bold hover:bg-amber-800 transition-colors ${FOCUS_RING}`}
                    >
                      <FileText className="h-5 w-5" aria-hidden="true" />
                      View Approved Label Document
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : (
                    <p className="mt-3 text-base font-semibold text-amber-950">
                      The approved label document is temporarily unavailable — please contact the store before purchasing.
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-10">
                <span className="text-4xl font-extrabold text-foreground">{product.priceLabel}</span>
                {/* Module 12.4 (SRS 3.14.10, Standard+): "Buy more, save more" - server-gated tiers. */}
                <VolumePricingTable basePrice={basePrice} basePriceLabel={product.priceLabel} tiers={volumeTiers} />
                {product.rating && (
                  <div className="flex items-center gap-2 bg-yellow-50 px-3 py-1.5 rounded-lg border border-yellow-100">
                    <Star fill="currentColor" className="w-5 h-5 text-[color:var(--accent)]" aria-hidden="true" />
                    <span className="text-lg font-bold text-yellow-800">{product.rating} Rating</span>
                  </div>
                )}
                {/* Low-stock scarcity cue — farmer-facing; same threshold rule as the Dashboard (lib/low-stock.ts). */}
                {product.lowStock && <span className="text-base font-semibold text-amber-700">Only {product.stock} left</span>}
                {outOfStock && <span className="text-base font-semibold text-muted-foreground">Out of stock</span>}
              </div>

              {/* BUNDLES (SRS 3.14.9, Standard+) — NOTHING TO SHOW YET, by design. "Also available in
                  the {bundle} kit" call-outs go HERE, above the CTA, once the Bundle module exists. */}

              {/* CTA: Add to Cart (desktop here; mobile uses the sticky bar below), or — out of stock —
                  the back-in-stock opt-in at every width (an inline email form doesn't fit a sticky bar). */}
              {outOfStock ? (
                <BackInStockButton productId={product.id} enabled={backInStockEnabled} isCustomer={isCustomer} />
              ) : purchasable ? (
                <AddToCartButton productId={product.id} variant="hero" className="hidden md:flex w-auto" />
              ) : null}
            </motion.div>

            {/* Right Image */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4 }}
              className="relative aspect-square max-w-lg mx-auto w-full"
            >
              <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[2rem] border border-white/60 bg-gradient-to-br from-secondary/5 to-primary/5 p-8 shadow-[0_24px_50px_color-mix(in_srgb,var(--primary)_12%,transparent)]">
                <div className="absolute inset-0 bg-[color:var(--secondary)]/5 rounded-full blur-[80px]" />
                <motion.div whileHover={{ scale: 1.05 }} className="relative w-full h-full transition-transform duration-500 flex items-center justify-center">
                  {heroImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote (Cloudinary) and next.config has no remotePatterns
                    <img
                      src={heroImage}
                      alt={`${product.name} product photo`}
                      className="absolute inset-0 h-full w-full object-contain drop-shadow-[0_20px_30px_color-mix(in_srgb,var(--primary)_30%,transparent)] rounded-[22px]"
                    />
                  ) : (
                    <Leaf className="w-32 h-32 text-[color:var(--secondary)]/30" aria-hidden="true" />
                  )}
                </motion.div>
              </div>
            </motion.div>
          </div>
        </Container>
      </section>

      {/* 2. PROBLEM -> SOLUTION STORYTELLING */}
      <section className="py-24 bg-muted relative overflow-hidden">
        <Container>
          <div className="max-w-3xl mx-auto text-center">
            <motion.div initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-100px" }} className="mb-16">
              <h2 className="text-3xl md:text-5xl font-bold text-muted-foreground mb-6">Are pests damaging your crops?</h2>
              <div className="w-1 h-16 bg-gradient-to-b from-muted-foreground/30 to-[color:var(--secondary)] mx-auto rounded-full" />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-100px" }}
              className="px-8 py-12 rounded-3xl bg-card border border-[color:var(--secondary)]/20 shadow-[0_20px_40px_color-mix(in_srgb,var(--secondary)_10%,transparent)] relative"
            >
              <div className="absolute -top-6 left-1/2 -translate-x-1/2 w-12 h-12 bg-gradient-to-br from-[color:var(--primary)] to-[color:var(--secondary)] rounded-full flex items-center justify-center shadow-lg shadow-[color:var(--primary)]/20">
                <CheckCircle className="text-white w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="text-2xl md:text-4xl font-extrabold text-[color:var(--primary)] mb-4">{product.name} protects instantly.</h3>
              <p className="text-lg text-muted-foreground">
                A scientifically proven formula designed to restore the health of your farm and ensure maximum yield. Say goodbye to crop damage.
              </p>
            </motion.div>
          </div>
        </Container>
      </section>

      {/* 3. KEY BENEFITS (GLASS CARDS) */}
      <section className="py-20 bg-card relative">
        <Container>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              { icon: ShieldCheck, title: "Fast Elimination", desc: "Stops active threats within 24 hours of application." },
              { icon: TrendingUp, title: "Improves Yield", desc: "Healthier crops directly translate to higher profitability." },
              { icon: Leaf, title: "Reliable Protection", desc: "Long-lasting residual shield preventing future outbreaks." },
            ].map((benefit, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 }}
                className="group p-8 rounded-3xl bg-muted border border-border hover:bg-card hover:shadow-[0_20px_40px_color-mix(in_srgb,var(--secondary)_10%,transparent)] hover:border-[color:var(--secondary)]/20 transition-all duration-300"
              >
                <div className="w-14 h-14 rounded-full bg-[color:var(--secondary)]/15 flex items-center justify-center mb-6 group-hover:scale-110 group-hover:bg-[color:var(--secondary)] transition-all duration-300">
                  <benefit.icon className="w-7 h-7 text-[color:var(--primary)] group-hover:text-white transition-colors" aria-hidden="true" />
                </div>
                <h4 className="text-xl font-bold text-foreground mb-2">{benefit.title}</h4>
                <p className="text-muted-foreground">{benefit.desc}</p>
              </motion.div>
            ))}
          </div>
        </Container>
      </section>

      {/* 4. USAGE TIMELINE */}
      <section className="py-24 bg-primary-glass text-white relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,color-mix(in_srgb,var(--secondary)_10%,transparent),transparent)] pointer-events-none" />
        <Container>
          <div className="text-center mb-16 relative z-10">
            <h2 className="text-3xl font-bold mb-4">The path to recovery</h2>
            <p className="text-muted-foreground">Watch your crops transform in just one week.</p>
          </div>

          <div className="max-w-4xl mx-auto relative z-10">
            {/* Background line */}
            <div className="absolute left-[39px] md:left-1/2 md:-translate-x-1/2 top-4 bottom-4 w-1 bg-white/10 rounded-full" />

            {/* Animated fill line */}
            <motion.div
              style={{ scaleY: scaleX }}
              className="absolute left-[39px] md:left-1/2 md:-translate-x-1/2 top-4 bottom-4 w-1 bg-[color:var(--secondary)] rounded-full origin-top shadow-[0_0_20px_var(--secondary)]"
            />

            <div className="space-y-16">
              {[
                { day: "Day 1", title: "Apply Solution", desc: "Spray evenly across affected areas.", pos: "right" },
                { day: "Day 3", title: "Visible Reduction", desc: "Noticeable stop in pest activity.", pos: "left" },
                { day: "Day 7", title: "Full Protection", desc: "Crops resume healthy growth.", pos: "right" },
              ].map((step, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, x: step.pos === "left" ? -30 : 30 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, margin: "-100px" }}
                  className={`relative flex items-center gap-8 ${step.pos === "left" ? "md:flex-row-reverse" : "md:flex-row"} pl-16 md:pl-0`}
                >
                  {/* Node */}
                  <motion.div
                    whileInView={{ scale: [1, 1.2, 1], boxShadow: ["0 0 0px var(--secondary)", "0 0 20px var(--secondary)", "0 0 0px var(--secondary)"] }}
                    transition={{ delay: 0.2 }}
                    className="absolute left-[27px] md:left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary-glass border-4 border-[color:var(--secondary)] z-10"
                  />

                  {/* Content Card */}
                  <div className={`w-full md:w-1/2 ${step.pos === "left" ? "md:pr-16 md:text-right" : "md:pl-16"}`}>
                    <div className="p-6 rounded-2xl bg-white/5 border border-white/15 backdrop-blur-sm hover:border-[color:var(--secondary)]/50 transition-colors shadow-xl">
                      <span className="text-[color:var(--secondary)] font-bold text-sm uppercase tracking-wider mb-2 block">{step.day}</span>
                      <h4 className="text-xl font-bold mb-2">{step.title}</h4>
                      <p className="text-muted-foreground">{step.desc}</p>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* REVIEWS (SRS 3.3.3a) — the real, verified-purchase ProductReview list + form plug in HERE
          in that module. The pre-migration hardcoded demo reviews were removed (see header note). */}

      {/* 5. RELATED PRODUCTS — same category, this tenant only, ONE query (getRelatedProducts). */}
      {related.length > 0 && (
        <section className="py-20 bg-muted" aria-labelledby="related-heading">
          <Container>
            <h2 id="related-heading" className="text-3xl font-bold text-foreground mb-8">
              More in {product.categoryName}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {related.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          </Container>
        </section>
      )}

      {/* STICKY CTA (Mobile Only) — in-stock products only; out-of-stock uses the inline opt-in above. */}
      {!outOfStock && purchasable && (
        <div className="md:hidden fixed bottom-6 left-4 right-4 z-40 pb-safe">
          <AddToCartButton productId={product.id} variant="hero" className="w-full shadow-[0_10px_30px_color-mix(in_srgb,var(--primary)_40%,transparent)]" />
        </div>
      )}
    </motion.div>
  );
}
