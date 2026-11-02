"use client";

import { motion } from "framer-motion";
import { FadeImage } from "@/components/shared/FadeImage";

// Restrained scroll-reveal for About's prose sections — matches the whileInView convention
// CapabilitySection.tsx (4.3) already established, but DELIBERATELY smaller/quieter: this page is
// long-form reading content, not a marketing card grid, so a large y-offset or longer duration
// would distract from the text rather than invite it. A small 16px rise is enough to read as
// "considered," not "animated at you" — consistent with this page's own "editorial, prose-heavy"
// register from 4.7's UI Reference, same reasoning CapabilitySection documents for its own,
// larger-register choice.
//
// Framer Motion's whileInView honors prefers-reduced-motion via the root-level
// <MotionConfig reducedMotion="user"> in components/shared/MotionProvider.tsx (app/layout.tsx).
export function AboutSection({
  headline,
  body,
  imageUrl,
}: {
  headline: string;
  body: string | null;
  imageUrl: string | null;
}) {
  return (
    <motion.section
      className="py-10 first:pt-0"
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      viewport={{ once: true, margin: "-80px" }}
    >
      <h2 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{headline}</h2>
      {imageUrl && (
        <FadeImage
          src={imageUrl}
          alt=""
          width={640}
          height={480}
          className="mb-6 w-full rounded-2xl sm:float-right sm:ml-8 sm:mt-1 sm:w-56"
        />
      )}
      <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{body}</p>
      <div className="clear-both" />
    </motion.section>
  );
}
