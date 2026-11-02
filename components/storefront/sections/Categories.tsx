"use client";

import { createElement } from "react";
import { motion, Variants } from "framer-motion";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import type { HomeCategory } from "@/lib/storefront/home-catalog";
import { getSectionIcon } from "./section-icons";

// Module 7.2 — the tenant's LIVE Category rows (Module 6.3), not SectionContent and no longer
// data/categories.ts. The page omits this whole section when the tenant has zero categories, so
// this component always receives at least one. Card design is the original's; a category with no
// image gets the original's hero-style green gradient tile behind the glass panel instead of a
// broken background image.
export function Categories({ categories }: { categories: HomeCategory[] }) {
  const { ref, controls, variants } = useScrollReveal();

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.12,
      },
    },
  };

  return (
    <section
      id="categories"
      className="section-padding scroll-mt-24 bg-gradient-to-l from-primary/5 to-transparent"
    >
      <Container>
        {/* Heading */}
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-3xl mx-auto mb-16"
        >
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            Explore Crop <span className="text-secondary">Solutions</span>
          </h2>
          <p className="text-lg text-muted-foreground">
            Discover smart protection solutions tailored for modern agriculture
            and healthier crop yields.
          </p>
        </motion.div>

        {/* Categories Grid */}
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate={controls}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {categories.map((category) => (
            <motion.div key={category.id} variants={variants}>
              <Link
                href={`/products?category=${encodeURIComponent(category.id)}`}
                className="group relative block h-[280px] rounded-2xl overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {/* Background Image (or the gradient tile when the category has none) */}
                {category.image ? (
                  <div
                    className="absolute inset-0 bg-cover bg-center brightness-75 transition-transform duration-500 group-hover:scale-110"
                    style={{ backgroundImage: `url(${JSON.stringify(category.image)})` }}
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-tr from-primary to-secondary transition-transform duration-500 group-hover:scale-110" />
                )}

                {/* Dark Gradient Overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent" />

                {/* Glass Content */}
                <div className="relative z-10 h-full flex flex-col justify-end p-6">
                  <div className="backdrop-blur-md bg-white/10 border border-white/20 rounded-xl p-4 transition-all duration-300 group-hover:bg-white/20">

                    {/* Icon */}
                    <div className="w-12 h-12 rounded-lg bg-secondary/20 flex items-center justify-center text-secondary mb-3">
                      {createElement(getSectionIcon(category.icon, Leaf), { size: 24, "aria-hidden": true })}
                    </div>

                    {/* Title + product count */}
                    <div className="flex items-baseline justify-between gap-3 mb-1">
                      <h3 className="text-lg font-semibold text-white">{category.name}</h3>
                      <span className="shrink-0 text-xs font-medium text-white/80">
                        {category.productCount} {category.productCount === 1 ? "product" : "products"}
                      </span>
                    </div>

                    {/* Description */}
                    {category.description && (
                      <p className="text-white/70 text-sm leading-relaxed line-clamp-2">{category.description}</p>
                    )}
                  </div>
                </div>

                {/* Hover Glow */}
                <div className="absolute inset-0 rounded-2xl ring-1 ring-transparent group-hover:ring-secondary/40 transition-all duration-300" />
              </Link>
            </motion.div>
          ))}
        </motion.div>
      </Container>
    </section>
  );
}
