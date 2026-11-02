"use client";

import { motion } from "framer-motion";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useScrollReveal } from "@/hooks/useScrollReveal";
import { Lock, Mail, Sprout, Users } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";

// Module 7.2 — copy (eyebrow, headline, intro, trust line, input placeholder, button label, fine
// print) comes from the tenant's `home/newsletter` SectionContent row. The <form> itself is the
// original's, untouched: it has NO submission logic (onSubmit only calls preventDefault — there is
// no newsletter model/route in the codebase yet), so there was no working submission to preserve.
export function Newsletter({ content }: { content: ResolvedSection<"newsletter"> }) {
  const { ref, controls, variants } = useScrollReveal();
  const { headline, subheadline, body } = content;

  return (
    <section className="section-padding bg-primary relative overflow-hidden">
      {/* Texture background */}
      <div className="absolute inset-0 bg-agriculture-pattern opacity-10 pointer-events-none" />
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-white/5 rounded-full blur-3xl" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-white/5 rounded-full blur-3xl" />

      <Container className="relative z-10">
        <motion.div
          ref={ref}
          initial="hidden"
          animate={controls}
          variants={variants}
          className="max-w-4xl mx-auto bg-white/10 backdrop-blur-md rounded-3xl p-8 md:p-12 border border-white/20 shadow-2xl flex flex-col md:flex-row items-center gap-10"
        >
          {/* Left: Copy */}
          <div className="w-full md:w-1/2 text-white">
            {body.eyebrow && (
              <Badge className="mb-4 bg-secondary/20 text-white border border-secondary/30 hover:bg-secondary/30 px-3 py-1 text-xs font-semibold uppercase tracking-widest">
                <Sprout className="w-3 h-3 mr-1" /> {body.eyebrow}
              </Badge>
            )}
            <h2 className="mb-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl">
              <Highlighted text={headline} highlight={body.highlight} />
            </h2>
            {subheadline && <p className="text-white/80 text-lg leading-relaxed">{subheadline}</p>}
            {/* Trust indicator */}
            {body.trustLine && (
              <div className="mt-5 flex items-center gap-2 text-white/70 text-sm">
                <Users className="w-4 h-4 text-secondary" />
                <span>{body.trustLine}</span>
              </div>
            )}
          </div>

          {/* Right: Expanding Input CTA */}
          <div className="w-full md:w-1/2">
            <form onSubmit={(e) => e.preventDefault()}>
              <div className="group relative w-full">

                {/* Leaf glow pulse — visible on focus */}
                <div className="absolute inset-0 rounded-full bg-secondary/10 blur-xl opacity-0 group-focus-within:opacity-100 transition duration-500 pointer-events-none" />

                {/* Mail icon */}
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-white/70 w-5 h-5 z-10 transition-colors duration-300 group-focus-within:text-secondary" />

                {/* Expanding pill input */}
                <Input
                  type="email"
                  placeholder={body.placeholder}
                  aria-label={body.placeholder}
                  required
                  className="h-14 w-full rounded-full border border-white/25 bg-white/10 pl-12 pr-36 text-base text-white placeholder:text-white/70 focus-visible:border-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-0"
                />

                {/* Subscribe button — slides in on focus */}
                <Button
                  type="submit"
                  className="absolute right-2 top-1/2 h-10 -translate-y-1/2 rounded-full bg-white px-5 text-sm font-semibold text-primary shadow-sm transition-transform hover:bg-white/90 active:scale-[0.98]"
                >
                  {body.buttonLabel}
                </Button>
              </div>
            </form>

            {body.finePrint && (
              <p className="mt-4 flex items-start gap-2 pl-2 text-xs text-white/80">
                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{body.finePrint}</span>
              </p>
            )}
          </div>
        </motion.div>
      </Container>
    </section>
  );
}
