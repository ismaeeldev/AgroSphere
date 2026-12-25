import type { ReactNode } from "react";
import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { cn } from "@/lib/utils";

// Shared storefront page header: a dark green panel over the field photograph, matching the Products
// banner. Server-safe (pure CSS), so any page can use it. `children` renders under the intro.
export function PageBanner({ eyebrow, title, intro, bodyText, className, children, image = "/images/storefront/hero-sprayers.webp", titleAttrs, introAttrs }: { titleAttrs?: Record<string, string>; introAttrs?: Record<string, string>; image?: string; eyebrow?: string; title: ReactNode; intro?: ReactNode; bodyText?: string | null; className?: string; children?: ReactNode }) {
  return (
    <Container>
      <div className={cn("page-rise relative isolate mb-8 overflow-hidden rounded-[2rem] bg-primary-glass px-6 py-10 shadow-[0_30px_70px_-34px_rgba(17,59,19,0.7)] sm:px-12 sm:py-14", className)}>
        <Image src={image} alt="" aria-hidden="true" fill priority sizes="(min-width: 1280px) 1216px, 100vw" quality={60} className="-z-10 object-cover object-center opacity-70" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-primary-glass/95 via-primary-glass/65 to-primary-glass/10" />
        <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -right-16 -top-16 -z-10 h-64 w-64 rounded-full bg-secondary/30 blur-3xl" />
        {eyebrow && <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">{eyebrow}</span>}
        {/* the accent span (text-secondary) is 1.75-4.1:1 on the dark glass, so inside the banner it renders white with a secondary underline accent (decorative, non-text) */}
        <h1 {...titleAttrs} className="max-w-3xl text-3xl font-extrabold tracking-tight text-white md:text-5xl [&_.text-secondary]:text-white [&_.text-secondary]:underline [&_.text-secondary]:decoration-secondary [&_.text-secondary]:decoration-4 [&_.text-secondary]:underline-offset-8">{title}</h1>
        {intro && <p {...introAttrs} className="mt-3 max-w-2xl text-base leading-relaxed text-white md:text-lg">{intro}</p>}
        {bodyText && <p className="mt-3 max-w-2xl whitespace-pre-line text-sm leading-relaxed text-white">{bodyText}</p>}
        {children}
      </div>
    </Container>
  );
}
