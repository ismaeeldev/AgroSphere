import { createElement } from "react";
import Link from "next/link";
import { ArrowRight, Leaf } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { Reveal, Stagger, StaggerItem } from "@/components/shared/Reveal";
import type { HomeCategory } from "@/lib/storefront/home-catalog";
import { getSectionIcon } from "./section-icons";

// Local fallback photography when a tenant has not uploaded a category image (matched by name).
function fallbackCategoryImage(name: string): string {
  const n = name.toLowerCase();
  const f =
    n.includes("insect") || n.includes("pest") ? "insect"
    : n.includes("fung") || n.includes("disease") ? "fungus"
    : n.includes("herb") || n.includes("weed") ? "weed"
    : n.includes("organic") ? "organic"
    : n.includes("fert") || n.includes("growth") || n.includes("nutri") ? "growth"
    : "crop";
  return `/images/storefront/cat-${f}.webp`;
}

// The tenant's LIVE Category rows. The page omits this section when the tenant has none.
export function Categories({ categories }: { categories: HomeCategory[] }) {
  return (
    <section id="categories" className="section-padding bg-white pt-28 lg:pt-32">
      <Container>
        <Reveal className="mb-12 flex flex-col items-center gap-5 text-center md:flex-row md:items-end md:justify-between md:text-left">
          <div>
            <span className="mb-3 inline-flex items-center gap-3 text-sm font-semibold text-primary-ink">
              <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
              Our Product Range
              <span className="h-px w-8 bg-primary/40 md:hidden" aria-hidden="true" />
            </span>
            <h2 className="text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem]">
              Complete Protection for Every <span className="text-primary-ink">Crop</span>
            </h2>
          </div>
          <Link
            href="/products"
            className="group inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-primary/20 bg-white px-6 text-sm font-semibold text-primary-ink shadow-sm transition-all duration-300 hover:scale-[1.03] hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            View All Products
            <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </Reveal>

        <Stagger className="flex flex-wrap justify-center gap-4">
          {categories.map((category) => (
            <StaggerItem key={category.id} className="w-[calc(50%-0.5rem)] lg:w-[calc(20%-0.8rem)]">
              <Link
                href={`/products?category=${encodeURIComponent(category.id)}`}
                className="group relative block aspect-[3/4] overflow-hidden rounded-3xl bg-primary-glass shadow-[0_18px_40px_-24px_rgba(17,59,19,0.6)] outline-none ring-1 ring-black/5 transition-all duration-500 hover:-translate-y-2 hover:shadow-[0_34px_60px_-26px_rgba(17,59,19,0.7)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <div
                  className="absolute inset-0 bg-cover bg-center transition-transform duration-[900ms] ease-out group-hover:scale-110"
                  style={{ backgroundImage: `url(${JSON.stringify(category.image ?? fallbackCategoryImage(category.name))})` }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-primary-glass via-primary-glass/40 to-transparent" />
                <div className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/25 to-transparent opacity-0 transition-all duration-[900ms] ease-out group-hover:left-[130%] group-hover:opacity-100" />
                <span className="absolute left-4 top-4 flex h-10 w-10 items-center justify-center rounded-2xl bg-white/90 text-primary-ink shadow-md backdrop-blur">
                  {createElement(getSectionIcon(category.icon, Leaf), { size: 19, "aria-hidden": true })}
                </span>
                <span className="absolute right-4 top-4 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-primary-ink shadow-sm backdrop-blur">
                  {category.productCount} {category.productCount === 1 ? "product" : "products"}
                </span>
                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  <h3 className="text-xl font-extrabold tracking-tight">{category.name}</h3>
                  <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-500 ease-out group-hover:grid-rows-[1fr] group-focus-visible:grid-rows-[1fr]">
                    <p className="overflow-hidden text-sm leading-relaxed text-white/80">
                      <span className="mt-1.5 line-clamp-3 block">{category.description ?? "Browse the full range"}</span>
                    </p>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-secondary">
                    Shop now
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      </Container>
    </section>
  );
}
