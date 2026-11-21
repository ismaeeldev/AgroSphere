import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { ArrowRight, Calculator, FlaskConical, Grid2x2, ShoppingBag, Sparkles, Sprout, Truck, Headset, Boxes } from "lucide-react";
import Image from "next/image";
import { preload } from "react-dom";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import type { HomeProduct } from "@/lib/storefront/home-catalog";
import { Highlighted } from "./Highlighted";

/** A trust point computed from the tenant's real data (never CMS boilerplate). */
export type HeroFact = { kind: "products" | "delivery" | "support"; text: string };
const FACT_ICON = { products: Boxes, delivery: Truck, support: Headset } as const;
// Old seeded copy that made unverifiable claims; tenants who never edited it must not keep showing it.
// SF-C LCP: three pre-sized WebP renditions of the field photo (640 = 24 KB, 1024 = 65 KB, 1600 = 150 KB, q52) instead of the 2200 px / 520 KB source through
// the optimiser. The browser picks by viewport; ONE preload (the LCP image) is emitted with the same srcset.
const HERO_SRCSET = "/images/storefront/hero-sprayers-640.webp 640w, /images/storefront/hero-sprayers-1024.webp 1024w, /images/storefront/hero-sprayers-1600.webp 1600w";
const HERO_SIZES = "100vw";
const LEGACY_EYEBROW = "Certified Crop Protection";

// SF-C hero. Server component, CSS-only entrance (sf-stagger: fade + 10px rise, starts at first paint, no JS, off under reduced motion), so the
// h1 is the LCP element and is never hidden waiting for hydration. One value prop, one primary + one secondary CTA, at most 3 factual trust
// points. Nothing here is invented: product cards are the tenant's real first products, facts come from live data, no urgency / counts / ratings.
// Layout is reserved with svh min-heights and aspect-ratio boxes; with zero products and no image the copy column simply centres.
export function Hero({
  content,
  showCategoriesCta,
  diagnoseLive = false,
  chatLive = false,
  products,
  facts = [],
  notice = null,
}: {
  content: ResolvedSection<"hero">;
  showCategoriesCta: boolean;
  /** Business plan: show the /diagnose entry. */
  diagnoseLive?: boolean;
  chatLive?: boolean;
  products: HomeProduct[];
  facts?: HeroFact[];
  /** Real store state (e.g. online checkout paused); never promotional. */
  notice?: string | null;
}) {
  preload("/images/storefront/hero-sprayers-1024.webp", { as: "image", imageSrcSet: HERO_SRCSET, imageSizes: HERO_SIZES, fetchPriority: "high" });
  const { headline, subheadline, imageUrl, body } = content;
  const shown = products.filter((p) => p.image).slice(0, 3);
  const eyebrow = body.eyebrow && body.eyebrow !== LEGACY_EYEBROW ? body.eyebrow : "";
  const trust = facts.slice(0, 3);

  return (
    <section className="relative isolate z-10 bg-primary-glass pb-44 pt-32 lg:min-h-[min(44rem,100svh)] lg:pb-52 lg:pt-40">
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized static renditions, see HERO_SRCSET */}
        <img src="/images/storefront/hero-sprayers-1024.webp" srcSet={HERO_SRCSET} sizes={HERO_SIZES} alt="" width={1600} height={900} fetchPriority="high" decoding="async" className="absolute inset-0 -z-10 h-full w-full object-cover object-[50%_60%] saturate-[1.2] brightness-[1.05]" />
        <div className="absolute inset-x-0 top-0 -z-10 h-40 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-primary-glass/80 via-primary-glass/50 to-primary-glass/80 lg:bg-gradient-to-r lg:from-primary-glass/90 lg:via-primary-glass/55 lg:to-primary-glass/10" />
        <div className="absolute inset-x-0 bottom-0 -z-10 h-56 bg-gradient-to-t from-primary-glass/60 to-transparent" />
      </div>

      <Container className="relative">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="sf-stagger flex min-w-0 flex-col items-start lg:col-span-6">
            {notice && (
              <p role="status" className="mb-5 max-w-md rounded-xl border border-white/30 bg-black/25 px-4 py-2.5 text-sm font-medium text-white backdrop-blur">{notice}</p>
            )}
            {eyebrow && (
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-sm font-semibold text-white backdrop-blur">
                <Sprout size={16} aria-hidden="true" />
                {eyebrow}
              </div>
            )}
            <h1 className="mb-5 max-w-xl text-[2.4rem] font-extrabold leading-[1.05] tracking-tight text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.35)] sm:text-5xl xl:text-[3.5rem]">
              <Highlighted text={headline} highlight={body.highlight} className="text-white underline decoration-[color-mix(in_srgb,var(--secondary)_55%,white)] decoration-4 underline-offset-[10px]" />
            </h1>
            {subheadline && <p className="mb-8 max-w-md text-base leading-relaxed text-white sm:text-lg">{subheadline}</p>}
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link
                href="/products"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-secondary px-8 text-base font-semibold text-secondary-foreground ring-1 ring-white/35 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.5)] transition-[box-shadow,transform] duration-200 hover:shadow-[0_16px_36px_-10px_rgba(0,0,0,0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary-glass active:scale-[0.97]"
              >
                {body.primaryCtaLabel}
                <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
              </Link>
              {showCategoriesCta && (
                <Link
                  href="#categories"
                  className="group inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/50 bg-white/10 px-8 text-base font-semibold text-white backdrop-blur transition-colors duration-200 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary-glass active:scale-[0.97]"
                >
                  {body.secondaryCtaLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </div>

            {trust.length > 0 && (
              <ul className="mt-10 flex w-full max-w-xl flex-col gap-2.5 rounded-2xl bg-black/25 px-5 py-4 ring-1 ring-white/20 backdrop-blur sm:w-auto sm:flex-row sm:flex-wrap sm:gap-x-7 sm:gap-y-2">
                {trust.map((f) => {
                  const Icon = FACT_ICON[f.kind];
                  return (
                    <li key={f.kind} className="flex items-center gap-2.5 text-sm font-semibold text-white">
                      <Icon className="h-4 w-4 shrink-0 text-white" aria-hidden="true" />
                      <span className="tabular-nums">{f.text}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="relative min-w-0 lg:col-span-6">
            {shown.length >= 2 ? (
              <div className="sf-fade-in mx-auto flex max-w-xl items-end justify-center gap-3 pb-6 sm:gap-5">
                {shown.map((p, i) => {
                  const center = shown.length === 3 ? i === 1 : i === 0;
                  return (
                    <Link
                      key={p.id}
                      href={`/products/${p.id}`}
                      className={`group block overflow-hidden rounded-3xl bg-white p-2 shadow-[0_30px_60px_-24px_rgba(17,59,19,0.55)] ring-1 ring-black/5 transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${center ? "z-10 w-[40%] -translate-y-6 hover:-translate-y-7" : "w-[30%]"}`}
                    >
                      <div className="aspect-[4/5] overflow-hidden rounded-2xl bg-muted">
                        {/* eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote */}
                        <img src={deliveryImageUrl(p.image, 260) ?? p.image!} alt="" width={260} height={325} decoding="async" className="h-full w-full object-cover" />
                      </div>
                      <div className="px-2 pb-2 pt-3">
                        <p className="truncate text-xs font-bold text-foreground sm:text-sm">{p.name}</p>
                        <p className="text-xs font-semibold tabular-nums text-primary-ink">{p.priceLabel}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              imageUrl && (
                <div className="sf-fade-in relative mx-auto aspect-[4/3] max-w-xl overflow-hidden rounded-[2rem] shadow-2xl ring-1 ring-black/5">
                  <Image src={imageUrl} alt="" fill sizes="(min-width:1024px) 50vw, 100vw" className="object-cover" unoptimized={!imageUrl.startsWith("/")} />
                </div>
              )
            )}
          </div>
        </div>
      </Container>

      {/* Quick actions overlap the hero edge. Every card links to a page that exists. */}
      <div className="absolute inset-x-0 bottom-0 z-10 translate-y-1/2">
        <Container>
          <div className="sf-fade-up grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
            {[
              { href: "/products", label: "Explore products", hint: "Browse the full range", Icon: ShoppingBag },
              ...(showCategoriesCta ? [{ href: "#categories", label: "Shop by crop need", hint: "Insects, weeds, disease", Icon: Grid2x2 }] : []),
              ...(chatLive ? [{ href: "/chatbot", label: "Ask the AI assistant", hint: "Get a recommendation", Icon: Sparkles }] : []),
              ...(diagnoseLive ? [{ href: "/diagnose", label: "Diagnose a crop problem", hint: "Upload a photo", Icon: FlaskConical }] : []),
              { href: "/precision-dose", label: "Dose calculator", hint: "Work out the right amount", Icon: Calculator },
            ].map(({ href, label, hint, Icon }) => (
              <Link
                key={label}
                href={href}
                className="group flex min-h-11 items-center gap-3 rounded-2xl bg-card p-3.5 shadow-[0_24px_50px_-24px_rgba(0,0,0,0.55)] ring-1 ring-black/5 transition-[transform,box-shadow] duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:p-4"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-foreground">{label}</span>
                  <span className="hidden truncate text-xs text-muted-foreground sm:block">{hint}</span>
                </span>
              </Link>
            ))}
          </div>
        </Container>
      </div>
    </section>
  );
}
