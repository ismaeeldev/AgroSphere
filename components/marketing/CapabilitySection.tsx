"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { ProductFrame } from "@/components/marketing/ProductFrame";
import { ProductMock, type MockView } from "@/components/marketing/mockups/ProductMock";
import { Reveal, Tilt } from "@/components/marketing/motion";
import { cn } from "@/lib/utils";

// Alternating capability deep-dive for the Features page. `view` is a product mock drawn from sample data (captioned as such, never a customer claim); when a
// section has no view yet the text takes the full width instead of showing a fake image.
// Framer Motion honours prefers-reduced-motion through the root <MotionConfig reducedMotion="user"> (components/shared/MotionProvider.tsx).
export function CapabilitySection({
  index,
  headline,
  body,
  view,
  demoHref,
  shot,
  anchorId,
}: {
  index: number;
  headline: string;
  body: string | null;
  view: MockView | null;
  demoHref: string;
  /** Real screenshot of the demo store (sample data); preferred over the CSS mock when present. */
  shot?: { src: string; alt: string; url?: string };
  /** Target for the page's jump links. */
  anchorId?: string;
}) {
  const imageOnRight = index % 2 === 1;
  const number = String(index + 1).padStart(2, "0");

  return (
    <Reveal as="section" className={cn("py-14 lg:py-20", index % 2 === 1 ? "bg-muted/30" : "bg-background")}>
      {anchorId && <span id={anchorId} aria-hidden="true" className="block h-0 scroll-mt-28" />}
      <Container>
        <div className={cn("grid grid-cols-1 items-center gap-12 lg:gap-16", (view || shot) && (imageOnRight ? "lg:grid-cols-[0.85fr_1.15fr]" : "lg:grid-cols-[1.15fr_0.85fr]"), (view || shot) && imageOnRight && "lg:grid-flow-col-dense")}>
          {(view || shot) && (
            <div className={cn(imageOnRight && "lg:col-start-2")}>
              <div className={cn("relative rounded-[2rem] p-4 sm:p-7", index % 2 === 0 ? "bg-gradient-to-br from-primary-glass via-primary to-brand-action" : "bg-gradient-to-br from-secondary/30 via-accent/20 to-secondary/10")}>
              <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 size-48 rounded-full bg-white/20 blur-3xl" />
              {shot ? (
                <>
                  <ProductFrame src={shot.src} alt={shot.alt} url={shot.url} sizes="(min-width: 1024px) 620px, 90vw" />
                  <p className={cn("mt-3 text-center text-xs", index % 2 === 0 ? "text-white/85" : "text-muted-foreground")}>Screenshot of a demo store with sample data.</p>
                </>
              ) : view ? (
                <Tilt max={3}>
                  <ProductMock view={view} label={`${headline} - illustration of the product with sample data`} />
                </Tilt>
              ) : null}
              </div>
            </div>
          )}

          <div className={cn((view || shot) && imageOnRight && "lg:col-start-1 lg:row-start-1")}>
            <span aria-hidden="true" className="font-display text-6xl font-semibold leading-none text-primary/75">{number}</span>
            <h2 className="font-display mt-3 text-3xl font-semibold leading-tight tracking-[-0.01em] text-foreground sm:text-4xl">{headline}</h2>
            {body && <p className="mt-4 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">{body}</p>}
            <Link
              href={demoHref}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-6 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary/10 px-4 text-sm font-semibold text-primary-ink outline-none mk-link focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Try it in the live demo
              <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </Link>
          </div>
        </div>
      </Container>
    </Reveal>
  );
}
