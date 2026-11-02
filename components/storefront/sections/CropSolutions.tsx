"use client";

import { createElement } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { Search } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { getSectionIcon } from "./section-icons";

// The original buttons' per-position icon colors (presentational, not CMS content).
const ICON_COLORS = ["text-destructive", "text-amber-500", "text-blue-500", "text-primary", "text-primary", "text-accent"];

// Module 7.2 — headline, intro and the problem buttons' icon/label come from the tenant's
// `home/crop-solutions` SectionContent row. Button behavior is the original's (scroll to the
// Products section), except when the tenant has no products: that section is omitted, so the
// button goes to the full catalog instead of doing nothing.
export function CropSolutions({ content }: { content: ResolvedSection<"crop-solutions"> }) {
  const { ref, controls, variants } = useScrollReveal();
  const router = useRouter();
  const { headline, subheadline, body } = content;

  const handleScrollToProducts = () => {
    const products = document.getElementById("products");
    if (products) products.scrollIntoView({ behavior: "smooth" });
    else router.push("/products");
  };

  return (
    <section className="section-padding bg-gradient-to-r from-primary/5 to-secondary/5 border-y border-border/50">
      <Container>
        <div className="flex flex-col md:flex-row items-center justify-between gap-12">
          {/* Left Text content */}
          <motion.div
            ref={ref}
            initial="hidden"
            animate={controls}
            variants={variants}
            className="w-full md:w-1/2 space-y-6 text-center md:text-left"
          >
            <h2 className="text-3xl font-extrabold text-foreground md:text-4xl">
              <Highlighted text={headline} highlight={body.highlight} />
            </h2>
            {subheadline && <p className="text-lg text-foreground/70">{subheadline}</p>}
          </motion.div>

          {/* Right Action cards */}
          <motion.div
            initial="hidden"
            animate={controls}
            variants={{
              hidden: { opacity: 0 },
              visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
            } as any}
            className="w-full md:w-1/2 grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            {body.items.map((problem, i) => (
              <motion.div key={`${i}-${problem.label}`} variants={variants} className="h-full">
                <Button
                  onClick={handleScrollToProducts}
                  variant="outline"
                  className="group/btn relative flex h-full min-h-16 w-full items-center justify-center gap-3 border-border/50 bg-card px-4 text-base font-semibold text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-muted active:scale-[0.98]"
                >
                  {/* Animated Top Border */}
                  <div className="relative z-10 rounded-full bg-foreground/5 p-2">
                    {createElement(getSectionIcon(problem.icon, Search), {
                      size: 24,
                      className: ICON_COLORS[i % ICON_COLORS.length],
                      "aria-hidden": true,
                    })}
                  </div>
                  <span className="relative z-10 transition-colors duration-500 group-hover/btn:text-primary">{problem.label}</span>
                </Button>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </Container>
    </section>
  );
}
