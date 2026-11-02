"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { Badge } from "@/components/ui/badge";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { TrendingUp, Leaf, ChevronLeft, ChevronRight, Quote } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";

// The original stories' per-position tag colors / result icons (presentational, not CMS content).
const TAG_COLORS = [
  "bg-amber-50 text-amber-700 border-amber-200",
  "bg-secondary/10 text-primary border-secondary/30",
  "bg-blue-50 text-blue-700 border-blue-200",
];
const RESULT_ICONS = [TrendingUp, Leaf, TrendingUp];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

// Module 7.2 — header copy and every story come from the tenant's `home/testimonials`
// SectionContent row (the page omits this section if the tenant saved an empty story list, so
// `items` always has at least one entry here). Carousel behavior/markup is the original's.
export function Testimonials({ content }: { content: ResolvedSection<"testimonials"> }) {
  const { ref, controls, variants } = useScrollReveal();
  const [activeIndex, setActiveIndex] = useState(0);
  const { headline, subheadline, body } = content;
  const stories = body.items;

  const safeIndex = activeIndex < stories.length ? activeIndex : 0;
  const active = stories[safeIndex];
  const ResultIcon = RESULT_ICONS[safeIndex % RESULT_ICONS.length];

  const prev = () => setActiveIndex((i) => (i === 0 ? stories.length - 1 : i - 1));
  const next = () => setActiveIndex((i) => (i >= stories.length - 1 ? 0 : i + 1));

  return (
    <section className="section-padding overflow-hidden bg-gradient-to-b from-background to-secondary/5">
      <Container>

        {/* Header */}
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="text-center max-w-2xl mx-auto mb-16"
        >
          {body.eyebrow && (
            <Badge className="mb-4 bg-secondary hover:bg-secondary/90 text-secondary-foreground px-4 py-1.5 text-sm font-semibold tracking-wide uppercase shadow-md shadow-secondary/30 border-none transition-transform hover:-translate-y-0.5">
              {body.eyebrow}
            </Badge>
          )}
          <h2 className="mb-4 text-3xl font-extrabold text-foreground md:text-4xl">
            <Highlighted text={headline} highlight={body.highlight} />
          </h2>
          {subheadline && <p className="text-lg text-foreground/70">{subheadline}</p>}
        </motion.div>

        {/* Story Card */}
        <AnimatePresence mode="wait">
          <motion.div
            key={safeIndex}
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
            className="max-w-5xl mx-auto"
          >
            <div className="bg-card border border-border rounded-[32px] shadow-2xl shadow-primary/5 overflow-hidden">

              {/* Top Tag Bar */}
              <div className="bg-primary px-8 py-4 flex items-center justify-between">
                {active.tag ? (
                  <span className={`text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full border ${TAG_COLORS[safeIndex % TAG_COLORS.length]}`}>
                    {active.tag}
                  </span>
                ) : (
                  <span />
                )}
                <span className="text-primary-foreground/70 text-xs font-medium tracking-widest uppercase">Case Study</span>
              </div>

              {/* Main Body */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">

                {/* Left: Big Quote + Journey */}
                <div className="lg:col-span-7 p-8 md:p-12 border-b lg:border-b-0 lg:border-r border-border">
                  {/* Big Quote */}
                  <div className="relative mb-10">
                    <Quote className="absolute -top-2 -left-2 text-secondary/15 w-16 h-16" />
                    <p className="text-xl md:text-2xl font-bold text-foreground leading-tight pl-8 italic">
                      &ldquo;{active.quote}&rdquo;
                    </p>
                  </div>

                  {/* Problem → Solution Journey */}
                  <div className="space-y-5">
                    <div className="flex gap-4 items-start group">
                      <div className="flex-shrink-0 mt-0.5 w-7 h-7 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center">
                        <span className="text-destructive text-xs font-extrabold">!</span>
                      </div>
                      <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-destructive mb-1">The Problem</p>
                        <p className="text-sm text-muted-foreground leading-relaxed">{active.problem}</p>
                      </div>
                    </div>

                    <div className="ml-3.5 w-px h-5 bg-gradient-to-b from-destructive/20 to-secondary/30" />

                    <div className="flex gap-4 items-start group">
                      <div className="flex-shrink-0 mt-0.5 w-7 h-7 rounded-full bg-secondary/10 border border-secondary/30 flex items-center justify-center">
                        <span className="text-secondary text-xs font-extrabold">✓</span>
                      </div>
                      <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-secondary mb-1">The Solution</p>
                        <p className="text-sm text-muted-foreground leading-relaxed">{active.solution}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right: Result + Author */}
                <div className="lg:col-span-5 p-8 md:p-10 flex flex-col justify-between bg-muted/50">

                  {/* Result Callout */}
                  <div className="bg-card border border-border/80 rounded-2xl p-6 shadow-sm mb-8">
                    <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-3 flex items-center gap-2">
                      <ResultIcon size={14} className="text-secondary" />
                      Result
                    </p>
                    <p className="text-5xl font-extrabold text-primary leading-none mb-1">
                      {active.resultValue}
                    </p>
                    <p className="text-sm font-semibold text-muted-foreground">{active.resultLabel}</p>
                    {active.product && (
                      <div className="mt-4 pt-4 border-t border-border">
                        <p className="text-xs text-muted-foreground">Product Used</p>
                        <p className="text-sm font-bold text-secondary">{active.product}</p>
                      </div>
                    )}
                  </div>

                  {/* Author Info (subtle) */}
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-extrabold text-sm shadow-md" aria-hidden="true">
                      {initials(active.name)}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-foreground">{active.name}</p>
                      <p className="text-xs text-muted-foreground">{[active.role, active.location].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>

                </div>
              </div>

              {/* Navigation Footer */}
              {stories.length > 1 && (
                <div className="px-8 py-5 border-t border-border flex items-center justify-between">
                  <div className="flex gap-2">
                    {stories.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setActiveIndex(i)}
                        aria-label={`Show story ${i + 1} of ${stories.length}: ${s.name}`}
                        aria-current={i === safeIndex ? "true" : undefined}
                        className={`rounded-full transition-all duration-300 ${
 i === safeIndex
 ?"w-8 h-2.5 bg-secondary"
 :"w-2.5 h-2.5 bg-muted hover:bg-muted-foreground/30"
 }`}
                      />
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={prev}
                      aria-label="Previous story"
                      className="w-10 h-10 max-md:min-h-11 rounded-full border border-border flex items-center justify-center hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all duration-300"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={next}
                      aria-label="Next story"
                      className="w-10 h-10 max-md:min-h-11 rounded-full border border-border flex items-center justify-center hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all duration-300"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>

      </Container>
    </section>
  );
}
