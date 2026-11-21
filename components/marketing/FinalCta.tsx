import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/shared/Container";
import { Magnetic, Reveal } from "@/components/marketing/motion";

// Closing call to action over real field photography (public/images/marketing/features-hero-band.webp).
export function FinalCta({ demoUrl }: { demoUrl: string }) {
  return (
    <section className="relative isolate overflow-hidden py-24 lg:py-32">
      <Image src="/images/marketing/features-hero-band.webp" alt="" fill sizes="100vw" className="-z-20 object-cover" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-br from-primary-glass/95 via-primary-glass/90 to-primary-glass/85" />
      <div className="mk-blob pointer-events-none absolute -left-24 top-0 -z-10 size-96 rounded-full bg-secondary/25 blur-[110px]" aria-hidden="true" />
      <Container className="flex flex-col items-center gap-6 text-center">
        <Reveal className="flex flex-col items-center gap-6">
        <h2 className="font-display max-w-3xl text-4xl font-semibold leading-[1.04] tracking-[-0.03em] text-balance text-primary-foreground sm:text-6xl">
          Put your crop-protection catalogue in front of every farmer you serve.
        </h2>
        <p className="max-w-xl text-base leading-relaxed text-primary-foreground/80 sm:text-lg">
          Apply in minutes, or click through the live demo first - the credentials are on the page.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Magnetic><Button
            render={<Link href="/get-started" />}
            nativeButton={false}
            className="mk-cta group h-14 gap-2 rounded-full bg-primary-foreground px-8 text-base font-semibold text-primary-glass hover:bg-primary-foreground/90"
          >
            Apply for your storefront
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
          </Button></Magnetic>
          <Button
            render={<a href={demoUrl} target="_blank" rel="noopener noreferrer" />}
            nativeButton={false}
            variant="outline"
            className="h-14 rounded-full border-primary-foreground/40 bg-transparent px-8 text-base font-semibold text-primary-foreground transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-300 hover:-translate-y-0.5 hover:bg-primary-foreground/10 hover:text-primary-foreground active:scale-[0.97]"
          >
            Explore the live demo
          </Button>
        </div>
        </Reveal>
      </Container>
    </section>
  );
}
