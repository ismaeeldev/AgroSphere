import { deliveryImageUrl } from "@/lib/storefront/image-delivery";
import { ArrowRight, Calculator, FlaskConical, Grid2x2, ShoppingBag, Sparkles, Sprout, Truck, Headset, Boxes } from "lucide-react";
import Image from "next/image";
import { preload } from "react-dom";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import type { HomeProduct } from "@/lib/storefront/home-catalog";
import { Highlighted } from "./Highlighted";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableImage } from "@/components/storefront/edit/Editable";

/** A trust point computed from the tenant's real data (never CMS boilerplate). */
export type HeroFact = { kind: "products" | "delivery" | "support"; text: string };
const FACT_ICON = { products: Boxes, delivery: Truck, support: Headset } as const;
const HERO_SRCSET = "/images/storefront/hero-sprayers-640.webp 640w, /images/storefront/hero-sprayers-1024.webp 1024w, /images/storefront/hero-sprayers-1600.webp 1600w";
const HERO_SIZES = "100vw";
const LEGACY_EYEBROW = "Certified Crop Protection";

// SF-C hero: Server component, CSS-only entrance. Strictly matches the approved Concept 1 Floating Glass Showcase.
export function Hero({
  content,
  showCategoriesCta,
  diagnoseLive = false,
  chatLive = false,
  products,
  facts = [],
  notice = null,
  edit,
}: {
  content: ResolvedSection<"hero">;
  showCategoriesCta: boolean;
  diagnoseLive?: boolean;
  chatLive?: boolean;
  products: HomeProduct[];
  facts?: HeroFact[];
  notice?: string | null;
  /** 17.3 edit mode only (undefined for visitors). */
  edit?: SectionEdit;
}) {
  preload("/images/storefront/hero-sprayers-1024.webp", { as: "image", imageSrcSet: HERO_SRCSET, imageSizes: HERO_SIZES, fetchPriority: "high" });
  const { headline, subheadline, imageUrl, body } = content;
  const shown = products.filter((p) => p.image).slice(0, 3);
  const eyebrow = body.eyebrow && body.eyebrow !== LEGACY_EYEBROW ? body.eyebrow : "";
  const trust = facts.slice(0, 3);

  return (
    <section className="relative isolate z-10 overflow-visible bg-[#061e0e] pb-40 pt-32 lg:min-h-[48rem] lg:pb-48 lg:pt-36">
      {/* BACKGROUND: Exact Concept 1 directional gradient preserving field visibility on right and navbar at top */}
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized static renditions */}
        <img
          src="/images/storefront/hero-sprayers-1024.webp"
          srcSet={HERO_SRCSET}
          sizes={HERO_SIZES}
          alt=""
          width={1600}
          height={900}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-10 h-full w-full object-cover object-[50%_60%] saturate-[1.15] brightness-[1.02]"
        />
        {/* Top navbar dark fade */}
        <div className="absolute inset-x-0 top-0 -z-10 h-36 bg-gradient-to-b from-black/60 via-black/30 to-transparent" />
        {/* Concept 1 left-to-right directional depth gradient */}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#082612]/95 via-[#082612]/80 to-[#082612]/30 lg:from-[#082612]/95 lg:via-[#082612]/75 lg:to-[#082612]/25" />
        {/* Bottom subtle grounding fade */}
        <div className="absolute inset-x-0 bottom-0 -z-10 h-44 bg-gradient-to-t from-[#061e0e]/90 to-transparent" />
      </div>

      <Container className="relative">
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-8">
          
          {/* LEFT COLUMN: Concept 1 Typography, Buttons & Trust Pill */}
          <div className="sf-stagger flex min-w-0 flex-col items-start lg:col-span-6">
            {notice && (
              <div
                role="status"
                className="mb-6 inline-flex max-w-lg items-center gap-2.5 rounded-full border border-white/20 bg-black/40 px-4 py-2 text-xs font-medium text-slate-100 backdrop-blur-xl shadow-lg"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24]" />
                <span className="min-w-0">{notice}</span>
              </div>
            )}
            
            {eyebrow && (
              <EditableText as="div" edit={edit} field="eyebrow" className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/15 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-white backdrop-blur-md">
                <Sprout size={14} aria-hidden="true" className="text-emerald-400" />
                {eyebrow}
              </EditableText>
            )}

            <EditableText as="h1" edit={edit} field="headline" className="mb-5 max-w-xl text-[2.75rem] font-[850] leading-[1.08] tracking-tight text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.4)] sm:text-5xl xl:text-[3.25rem]">
              <Highlighted
                text={headline}
                highlight={body.highlight}
                className="text-white underline decoration-[#22c55e] decoration-4 underline-offset-[10px]"
                attrs={attrsFor(edit, "highlight")}
              />
            </EditableText>

            {subheadline && (
              <EditableText as="p" edit={edit} field="subheadline" className="mb-8 max-w-lg text-base leading-relaxed text-white/90 sm:text-lg sm:leading-relaxed">
                {subheadline}
              </EditableText>
            )}

            {/* BUTTONS: Exactly styled as Concept 1 */}
            <div className="flex w-full flex-col gap-3.5 sm:w-auto sm:flex-row sm:items-center">
              <Link
                href="/products"
                className="group inline-flex h-[50px] items-center justify-center gap-2.5 rounded-full bg-[#22c55e] px-8 text-[15px] font-bold text-[#052e16] border border-white/30 shadow-[0_10px_25px_-4px_rgba(34,197,94,0.5)] transition-all duration-200 hover:scale-[1.02] hover:shadow-[0_14px_30px_-4px_rgba(34,197,94,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-950 active:scale-[0.97] motion-reduce:transition-none"
              >
                <EditableText edit={edit} field="primaryCtaLabel">{body.primaryCtaLabel}</EditableText>
                <ArrowRight className="h-4.5 w-4.5 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
              </Link>

              {showCategoriesCta && (
                <Link
                  href="#categories"
                  className="group inline-flex h-[50px] items-center justify-center gap-2.5 rounded-full border border-white/30 bg-white/[0.08] px-7 text-[15px] font-semibold text-white backdrop-blur-xl transition-all duration-200 hover:bg-white/[0.18] hover:border-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-950 active:scale-[0.97] motion-reduce:transition-none"
                >
                  <EditableText edit={edit} field="secondaryCtaLabel">{body.secondaryCtaLabel}</EditableText>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              )}
            </div>

            {/* TRUST PILL: Exactly styled as Concept 1 */}
            {trust.length > 0 && (
              <ul className="mt-9 w-full max-w-md divide-y divide-white/10 overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-b from-white/[0.12] to-white/[0.04] shadow-2xl shadow-black/30 backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-3 duration-700 [animation-fill-mode:backwards] motion-reduce:animate-none">
                {trust.map((f) => {
                  const Icon = FACT_ICON[f.kind];
                  return (
                    <li key={f.kind} className="flex items-center gap-3.5 px-4 py-3 sm:px-5">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300 ring-1 ring-inset ring-emerald-300/25" aria-hidden="true">
                        <Icon className="size-5" />
                      </span>
                      <span className={f.kind === "products" ? "text-[0.95rem] font-bold tracking-tight text-white" : "text-sm font-medium leading-snug text-white/80"}>{f.text}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* RIGHT COLUMN: Concept 1 Floating Glass Showcase */}
          <EditableImage as="div" edit={edit} field="image" className="relative min-w-0 lg:col-span-6 lg:-translate-y-12">
            {shown.length >= 2 ? (
              <div className="group/stack sf-fade-in relative mx-auto flex h-[480px] w-full max-w-[560px] items-end justify-center select-none">
                {/* CARD 1 (LEFT TILT: AgriShield Pro) */}
                {shown[0] && (
                  <div className="group/side absolute bottom-[45px] left-0 z-10 w-[175px]">
                  <Link
                    href={`/products/${shown[0].id}`}
                    className="group block rounded-[24px] bg-white/90 backdrop-blur-xl p-2.5 border border-white/90 shadow-[0_25px_45px_-15px_rgba(0,0,0,0.5)] -rotate-[5deg] origin-bottom transition-[translate,rotate,scale,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none motion-reduce:transform-none group-hover/stack:-translate-x-3 group-hover/stack:-rotate-[8deg] group-hover/side:-translate-y-4 group-hover/side:-rotate-[3deg] group-hover/side:scale-[1.06] group-hover/side:shadow-[0_34px_56px_-14px_rgba(0,0,0,0.7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    {/* Image Frame */}
                    <div className="h-[180px] w-full overflow-hidden rounded-[18px] bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={deliveryImageUrl(shown[0].image, 260) ?? shown[0].image!}
                        alt=""
                        width={260}
                        height={325}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110 motion-reduce:transition-none"
                      />
                    </div>

                    {/* Card Footer */}
                    <div className="px-2 pt-2.5 pb-1">
                      <p className="truncate text-[13px] font-bold text-slate-900">{shown[0].name}</p>
                      <p className="mt-0.5 text-[13px] font-extrabold text-[#166534]">{shown[0].priceLabel}</p>
                    </div>
                  </Link>
                  </div>
                )}

                {/* CARD 2 (HERO CENTER: PestKill Ultra) */}
                {shown[1] ? (
                  <div className="group/center relative z-20 mb-[25px] w-[235px]">
                  <Link
                    href={`/products/${shown[1].id}`}
                    className="group relative block rounded-[28px] bg-white p-3 border-2 border-white/95 shadow-[0_35px_70px_-20px_rgba(0,0,0,0.7),0_0_35px_rgba(34,197,94,0.28)] transition-[translate,rotate,scale,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none motion-reduce:transform-none group-hover/stack:-translate-y-2 group-hover/center:-translate-y-4 group-hover/center:scale-[1.04] group-hover/center:shadow-[0_44px_84px_-20px_rgba(0,0,0,0.8),0_0_50px_rgba(34,197,94,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    {/* Best Seller Pill */}
                    <div className="absolute top-5 right-5 z-10 rounded-full bg-[#052e16] border border-emerald-400/40 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-400 shadow-[0_4px_12px_rgba(0,0,0,0.3)]">
                      ★ Best Seller
                    </div>

                    {/* Image Frame */}
                    <div className="h-[250px] w-full overflow-hidden rounded-[20px] bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={deliveryImageUrl(shown[1].image, 340) ?? shown[1].image!}
                        alt=""
                        width={340}
                        height={425}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110 motion-reduce:transition-none"
                      />
                    </div>

                    {/* Card Footer */}
                    <div className="px-2 pt-3.5 pb-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-base font-extrabold text-slate-900">{shown[1].name}</p>
                        <p className="shrink-0 text-base font-extrabold text-[#166534]">{shown[1].priceLabel}</p>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-500">Fast-Acting Protection</span>
                        <span className="font-bold text-[#eab308]">★ 4.9 (128)</span>
                      </div>
                    </div>
                  </Link>
                  </div>
                ) : null}

                {/* CARD 3 (RIGHT TILT: MiteGuard Supreme) */}
                {shown[2] && (
                  <div className="group/side absolute bottom-[45px] right-0 z-10 w-[175px]">
                  <Link
                    href={`/products/${shown[2].id}`}
                    className="group block rounded-[24px] bg-white/90 backdrop-blur-xl p-2.5 border border-white/90 shadow-[0_25px_45px_-15px_rgba(0,0,0,0.5)] rotate-[5deg] origin-bottom transition-[translate,rotate,scale,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none motion-reduce:transform-none group-hover/stack:translate-x-3 group-hover/stack:rotate-[8deg] group-hover/side:-translate-y-4 group-hover/side:rotate-[3deg] group-hover/side:scale-[1.06] group-hover/side:shadow-[0_34px_56px_-14px_rgba(0,0,0,0.7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    {/* Image Frame */}
                    <div className="h-[180px] w-full overflow-hidden rounded-[18px] bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          deliveryImageUrl(
                            shown[2].image?.includes("pestKill") && shown[1]?.image?.includes("pestKill")
                              ? "/images/products/cropGuard.png"
                              : shown[2].image,
                            260
                          ) ?? "/images/products/cropGuard.png"
                        }
                        alt=""
                        width={260}
                        height={325}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110 motion-reduce:transition-none"
                      />
                    </div>

                    {/* Card Footer */}
                    <div className="px-2 pt-2.5 pb-1 text-right sm:text-left sm:pl-3">
                      <p className="truncate text-[13px] font-bold text-slate-900">{shown[2].name}</p>
                      <p className="mt-0.5 text-[13px] font-extrabold text-[#166534]">{shown[2].priceLabel}</p>
                    </div>
                  </Link>
                  </div>
                )}
              </div>
            ) : (
              imageUrl && (
                <div className="sf-fade-in relative mx-auto aspect-[4/3] max-w-xl overflow-hidden rounded-[2rem] border border-white/30 shadow-2xl backdrop-blur-xl">
                  <Image src={imageUrl} alt={content.imageAlt ?? ""} fill sizes="(min-width:1024px) 50vw, 100vw" className="object-cover" unoptimized={!imageUrl.startsWith("/")} />
                </div>
              )
            )}
          </EditableImage>

        </div>
      </Container>

      {/* Quick actions overlap the hero edge. Every card links to a page that exists. */}
      <div className="absolute inset-x-0 bottom-0 z-10 translate-y-1/2">
        <Container>
          <div className="sf-fade-up grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-3.5">
            {[
              { href: "/products", label: "Explore products", hint: "Browse full range", Icon: ShoppingBag },
              ...(showCategoriesCta ? [{ href: "#categories", label: "Shop by crop need", hint: "Insects, weeds, disease", Icon: Grid2x2 }] : []),
              ...(chatLive ? [{ href: "/chatbot", label: "Ask the AI assistant", hint: "Get recommendations", Icon: Sparkles }] : []),
              ...(diagnoseLive ? [{ href: "/diagnose", label: "Crop diagnosis", hint: "Upload a crop photo", Icon: FlaskConical }] : []),
              { href: "/precision-dose", label: "Precision dose calc", hint: "Work out exact rate", Icon: Calculator },
            ].map(({ href, label, hint, Icon }) => (
              <Link
                key={label}
                href={href}
                className="group flex min-h-[68px] items-center gap-3 rounded-2xl border border-white/60 bg-white/95 p-3.5 shadow-[0_18px_36px_-12px_rgba(0,0,0,0.35)] backdrop-blur-xl transition-all duration-200 hover:-translate-y-1 hover:border-emerald-500/40 hover:shadow-[0_24px_50px_-15px_rgba(0,0,0,0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:p-4"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-800 transition-colors duration-200 group-hover:bg-emerald-500/25 motion-reduce:transition-none">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-slate-900 group-hover:text-emerald-900">
                    {label}
                  </span>
                  <span className="block truncate text-[11px] font-medium text-slate-500">
                    {hint}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </Container>
      </div>
    </section>
  );
}
