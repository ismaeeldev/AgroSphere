"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Container } from "@/components/shared/Container";
import { FadeImage } from "@/components/shared/FadeImage";
import { cn } from "@/lib/utils";

// Alternating image/text capability deep-dive section, per 4.3's UI Reference — flat "Preview"
// card treatment (NOT BrowserFrame/tilt, which is reserved for Home's hero/walkthrough so it
// stays special). imageUrl is a Cloudinary placeholder; replace with a real captured screenshot
// once the corresponding capability module ships (SRS 1.3's release-checklist refresh model).
//
// Scroll-reveal fade-up on entry, same whileInView/viewport convention already established in
// components/storefront/sections/ChatFAQ.tsx — 5 sections spread down a long page need a real
// scroll-triggered reveal (not a mount-fire animate-in), unlike Home's near-the-fold sections.
//
// NOTE: Framer Motion honors prefers-reduced-motion via the root-level
// <MotionConfig reducedMotion="user"> in components/shared/MotionProvider.tsx (app/layout.tsx) —
// this also now covers ChatFAQ.tsx/GlobalTrust.tsx's pre-existing whileInView usage, closing the
// gap for every Framer-Motion-driven animation in the app at once.
export function CapabilitySection({
  index,
  headline,
  body,
  imageUrl,
  demoHref,
}: {
  index: number;
  headline: string;
  body: string | null;
  imageUrl: string | null;
  demoHref: string;
}) {
  const imageOnRight = index % 2 === 1;

  return (
    <motion.section
      className={cn("py-20", index % 2 === 1 ? "bg-muted/20" : "bg-background")}
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: "easeOut" }}
      viewport={{ once: true, margin: "-100px" }}
    >
      <Container>
        <div className={cn("grid grid-cols-1 items-center gap-12 lg:grid-cols-2", imageOnRight && "lg:grid-flow-col-dense")}>
          <div className={cn("relative aspect-video overflow-hidden rounded-2xl border shadow-2xl transition-all duration-300 hover:-translate-y-0.5 hover:shadow-2xl", imageOnRight && "lg:col-start-2")}>
            {imageUrl && (
              <FadeImage src={imageUrl} alt={headline} fill className="object-cover" unoptimized />
            )}
            <Badge variant="outline" className="absolute right-3 top-3 bg-background">
              Preview
            </Badge>
          </div>

          <div>
            <h3 className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{headline}</h3>
            {body && <p className="mt-3.5 text-base leading-relaxed text-muted-foreground">{body}</p>}
            <Link href={demoHref} className="group mt-5 inline-flex items-center text-sm font-semibold text-secondary hover:underline">
              Try it in the demo
              <ArrowRight className="ml-1.5 size-4 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1" />
            </Link>
          </div>
        </div>
      </Container>
    </motion.section>
  );
}
