"use client";

import { createElement } from "react";
import { motion } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { ShieldCheck } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { getSectionIcon } from "./section-icons";

// The original cards' per-position icon colors (presentational, not CMS content).
const ICON_COLORS = ["text-secondary", "text-accent", "text-primary", "text-blue-500", "text-secondary"];

// Module 7.2 — headline, eyebrow and the 3-5 cards' icon/title/text come from the tenant's
// `home/why-choose` SectionContent row. It renders as a normal section in document flow.
export function WhyChoose({ content }: { content: ResolvedSection<"why-choose"> }) {
  const { ref, controls, variants } = useScrollReveal();
  const { headline, body } = content;

  return (
    <section className="section-padding scroll-mt-24 border-t border-border bg-muted">
      <Container>
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-3xl mx-auto mb-16"
        >
          {body.eyebrow && (
            <span className="text-primary font-bold uppercase tracking-wider text-sm mb-2 block">{body.eyebrow}</span>
          )}
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            <Highlighted text={headline} highlight={body.highlight} />
          </h2>
        </motion.div>

        <motion.div
          initial="hidden"
          animate={controls}
          variants={{
            hidden: { opacity: 0 },
            visible: { opacity: 1, transition: { staggerChildren: 0.15 } },
          } as any}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8"
        >
          {body.items.map((feat, i) => (
            <motion.div
              key={i}
              variants={variants}
              className="group/card relative flex flex-col items-center overflow-hidden rounded-2xl border border-border/40 bg-card p-6 text-center shadow-sm transition-shadow duration-300 hover:shadow-md"
            >
              {/* Animated Top Border */}
              <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted">
                {createElement(getSectionIcon(feat.icon, ShieldCheck), {
                  size: 28,
                  className: ICON_COLORS[i % ICON_COLORS.length],
                  "aria-hidden": true,
                })}
              </div>
              <h3 className="text-xl font-bold text-foreground mb-3 transition-colors duration-500 group-hover/card:text-primary">{feat.title}</h3>
              <p className="text-foreground/70 leading-relaxed text-sm">
                {feat.description}
              </p>
            </motion.div>
          ))}
        </motion.div>
      </Container>
    </section>
  );
}
