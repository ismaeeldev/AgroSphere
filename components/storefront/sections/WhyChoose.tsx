import { createElement } from "react";
import { Container } from "@/components/shared/Container";
import { Reveal, Stagger, StaggerItem } from "@/components/shared/Reveal";
import { ArrowRight, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { getSectionIcon } from "./section-icons";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";

// Headline, eyebrow, intro and the icon tiles all come from the tenant's `home/why-choose` CMS row.
// Layout: photo | copy + CTA | 2x2 icon tiles. One reveal pattern (fade + rise), no horizontal offsets.
export function WhyChoose({ content, imageUrl, edit }: { content: ResolvedSection<"why-choose">; imageUrl?: string | null; edit?: SectionEdit }) {
  const { headline, subheadline, body } = content;
  const photo = imageUrl && imageUrl !== "/hero_image.png" ? imageUrl : "/images/storefront/hero-farmer.webp";


  return (
    <section className="section-padding relative overflow-hidden bg-white">
      <div className="pointer-events-none absolute -left-20 top-1/2 h-96 w-96 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(76,175,80,0.14),transparent_70%)]" />
      <Container className="relative">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="relative lg:col-span-5">
            <div className="relative aspect-[4/5] overflow-hidden rounded-[2.5rem] rounded-tl-[7rem] rounded-br-[7rem] shadow-[0_40px_80px_-30px_rgba(17,59,19,0.6)] ring-1 ring-black/5">
              <Image
                src={photo}
                alt=""
                fill
                sizes="(min-width:1024px) 42vw, 100vw"
                className="object-cover transition-transform duration-[1400ms] ease-out hover:scale-105"
                unoptimized={!photo.startsWith("/")}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary-glass/50 via-transparent to-transparent" />
            </div>
            {body.items[0] && (
              <div className="animate-float-slow absolute -bottom-5 right-3 flex max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-xl ring-1 ring-black/5 sm:-right-8 sm:max-w-none">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-bold text-foreground">{body.items[0].title}</span>
              </div>
            )}
          </Reveal>

          <Reveal delay={0.12} className="lg:col-span-7">
            {body.eyebrow && (
              <EditableText edit={edit} field="eyebrow" className="mb-3 inline-flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.16em] text-primary-ink">
                <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
                {body.eyebrow}
              </EditableText>
            )}
            <EditableText as="h2" edit={edit} field="headline" className="mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem] lg:leading-[1.1]">
              <Highlighted text={headline} highlight={body.highlight} attrs={attrsFor(edit, "highlight")} />
            </EditableText>
            {subheadline && <EditableText as="p" edit={edit} field="subheadline" className="mb-8 max-w-xl text-base leading-relaxed text-muted-foreground">{subheadline}</EditableText>}

            <Stagger className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {body.items.map((feat, i) => (
                <StaggerItem key={i} className="h-full">
                <EditableItem as="article" edit={edit} field={`item:items:${i}`} className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-[0_12px_32px_-26px_rgba(17,59,19,0.45)] transition-all duration-500 hover:-translate-y-2 hover:border-primary/30 hover:shadow-[0_28px_50px_-26px_rgba(17,59,19,0.55)]">
                  <span aria-hidden="true" className="absolute right-5 top-4 text-4xl font-black tracking-tighter text-primary/[0.07] transition-colors duration-500 group-hover:text-primary/[0.14]">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <EditableText edit={edit} field={`list:items:${i}:icon`} className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink transition-all duration-500 group-hover:rotate-[-6deg] group-hover:scale-110 group-hover:bg-primary group-hover:text-primary-foreground">
                    {createElement(getSectionIcon(feat.icon, ShieldCheck), { size: 24, "aria-hidden": true })}
                  </EditableText>
                  <EditableText as="h3" edit={edit} field={`list:items:${i}:title`} className="mb-1.5 text-base font-bold tracking-tight text-foreground">{feat.title}</EditableText>
                  <EditableText as="p" edit={edit} field={`list:items:${i}:description`} className="text-sm leading-relaxed text-muted-foreground">{feat.description}</EditableText>
                </EditableItem>
                </StaggerItem>
              ))}
            </Stagger>

            <Link
              href="/products"
              className="btn-shimmer group mt-10 inline-flex h-12 items-center gap-2 rounded-full bg-gradient-to-r from-primary via-primary-mid to-primary px-7 text-sm font-semibold text-primary-foreground shadow-lg transition-all duration-300 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.97]"
            >
              Discover products
              <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
