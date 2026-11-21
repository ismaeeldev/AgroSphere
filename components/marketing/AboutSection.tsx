"use client";

import { Reveal } from "@/components/marketing/motion";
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
    <Reveal as="section" className="py-16 first:pt-0 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-border/60">
      <span aria-hidden="true" className="mb-4 block h-1 w-12 rounded-full bg-gradient-to-r from-secondary to-brand-action" />
      <h2 className="font-display text-3xl font-semibold leading-[1.05] tracking-[-0.03em] text-balance text-foreground sm:text-5xl">{headline}</h2>
      <div className={imageUrl ? "mt-6 grid items-start gap-10 sm:grid-cols-[1fr_18rem]" : "mt-4"}>
        <p className="text-lg leading-[1.75] text-muted-foreground">{body}</p>
        {imageUrl && (
          <div className="rounded-[1.75rem] bg-secondary/[0.07] p-1.5 ring-1 ring-border/70 sm:order-last">
          <FadeImage
            src={imageUrl}
            alt=""
            width={640}
            height={480}
            className="w-full rounded-[calc(1.75rem-0.375rem)] shadow-[0_24px_48px_-28px_rgba(10,50,22,0.45)]"
          />
          </div>
        )}
      </div>
    </Reveal>
  );
}
