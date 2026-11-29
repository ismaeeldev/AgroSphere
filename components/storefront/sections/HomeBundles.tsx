import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { Reveal, Stagger, StaggerItem } from "@/components/shared/Reveal";
import type { StorefrontBundle } from "@/lib/bundles/server";
import { BundleCard } from "@/components/storefront/bundles/BundleCard";

// Home page "Bundles" section, just above the Solution finder: the store's first three ready-made bundles as the same cards the Bundles page uses,
// then a link to see them all. Nothing is invented: it shows live bundle rows only and the page omits the section when the store has none.
export function HomeBundles({ bundles, total }: { bundles: StorefrontBundle[]; total: number }) {
  const shown = bundles.slice(0, 3);
  if (shown.length === 0) return null;
  return (
    <section aria-labelledby="home-bundles-heading" className="section-padding relative overflow-hidden bg-background">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-16 h-80 w-80 rounded-full bg-secondary/10 blur-3xl" />
      <Container className="relative">
        <Reveal className="mx-auto mb-12 max-w-3xl text-center">
          <span className="mb-3 inline-flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.16em] text-primary-ink">
            <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
            Bundles
            <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
          </span>
          <h2 id="home-bundles-heading" className="mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem] lg:leading-[1.12]">
            Ready-made sets, <span className="text-secondary">priced to save</span>
          </h2>
          <p className="mx-auto max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">Everything for a crop or a season in one tap, at a bundle price lower than buying the products one by one.</p>
        </Reveal>

        <Stagger className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((b) => (
            <StaggerItem key={b.id} className="h-full">
              <BundleCard bundle={b} animate={false} />
            </StaggerItem>
          ))}
        </Stagger>

        <Reveal className="mt-10 flex justify-center">
          <Link
            href="/bundles"
            className="group inline-flex h-12 items-center gap-2 rounded-full border border-border bg-card px-7 text-sm font-semibold text-foreground shadow-sm outline-none transition-[translate,box-shadow,border-color] duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
          >
            {total > shown.length ? `See all ${total} bundles` : "View all bundles"}
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
          </Link>
        </Reveal>
      </Container>
    </section>
  );
}
