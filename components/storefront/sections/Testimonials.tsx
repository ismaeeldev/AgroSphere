"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { ChevronLeft, ChevronRight, TrendingUp } from "lucide-react";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

// prefers-reduced-motion, read once on the client (the carousel auto-advance is off when set).
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false
  );
}

function usePerView(): number {
  const [n, setN] = useState(1);
  useEffect(() => {
    const calc = () => setN(window.innerWidth >= 1024 ? 3 : window.innerWidth >= 700 ? 2 : 1);
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, []);
  return n;
}

// Header copy and every story come from the tenant's `home/testimonials` CMS row. Presented as a
// smooth card carousel (3 / 2 / 1 per view) that auto-advances every 5s, pausing on hover/focus.
export function Testimonials({ content, edit }: { content: ResolvedSection<"testimonials">; edit?: SectionEdit }) {
  const reduce = useReducedMotion();
  const perView = usePerView();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const { headline, subheadline, body } = content;
  const stories = body.items;

  const maxIndex = Math.max(0, stories.length - perView);
  const safe = Math.min(index, maxIndex);
  const canSlide = maxIndex > 0;

  useEffect(() => {
    if (!canSlide || paused || reduce) return;
    const id = window.setInterval(() => setIndex((i) => (Math.min(i, maxIndex) >= maxIndex ? 0 : Math.min(i, maxIndex) + 1)), 5000);
    return () => window.clearInterval(id);
  }, [canSlide, paused, reduce, maxIndex]);

  const prev = () => setIndex(safe === 0 ? maxIndex : safe - 1);
  const next = () => setIndex(safe >= maxIndex ? 0 : safe + 1);

  return (
    <section className="section-padding overflow-hidden bg-gradient-to-b from-background to-muted">
      <Container>
        <Reveal className="mx-auto mb-12 max-w-2xl text-center">
          {body.eyebrow && (
            <EditableText edit={edit} field="eyebrow" className="mb-3 inline-flex items-center gap-3 text-sm font-semibold text-primary-ink">
              <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
              {body.eyebrow}
              <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
            </EditableText>
          )}
          <EditableText as="h2" edit={edit} field="headline" className="mb-3 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl">
            <Highlighted text={headline} highlight={body.highlight} attrs={attrsFor(edit, "highlight")} />
          </EditableText>
          {subheadline && <EditableText as="p" edit={edit} field="subheadline" className="text-base text-muted-foreground md:text-lg">{subheadline}</EditableText>}
        </Reveal>

        <div
          className="relative"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          role="region"
          aria-roledescription="carousel"
          aria-label="Customer stories"
        >
          <div className="overflow-hidden px-1 py-4">
            <div
              className="flex transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `translateX(-${(safe * 100) / perView}%)` }}
            >
              {stories.map((s, i) => (
                <div key={i} className="shrink-0 px-2.5" style={{ width: `${100 / perView}%` }} aria-hidden={i < safe || i >= safe + perView}>
                  <EditableItem as="article" edit={edit} field={`item:items:${i}`} className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-border/60 bg-card p-7 shadow-[0_14px_36px_-26px_rgba(17,59,19,0.45)] transition-all duration-500 hover:-translate-y-2 hover:border-primary/25 hover:shadow-[0_32px_56px_-26px_rgba(17,59,19,0.55)]">
                    <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-gradient-to-r from-secondary via-primary-mid to-primary transition-transform duration-700 group-hover:scale-x-100" />
                    {(s.resultValue || s.resultLabel) && (
                      <div className="mb-5">
                        <EditableText as="p" edit={edit} field={`list:items:${i}:resultValue`} className="text-4xl font-black tracking-tight text-primary-ink">{s.resultValue}</EditableText>
                        <EditableText as="p" edit={edit} field={`list:items:${i}:resultLabel`} className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          <TrendingUp className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
                          {s.resultLabel}
                        </EditableText>
                      </div>
                    )}
                    <EditableText as="p" edit={edit} field={`list:items:${i}:quote`} className="mb-6 line-clamp-5 flex-1 text-[0.95rem] font-medium leading-relaxed text-foreground">&ldquo;{s.quote}&rdquo;</EditableText>
                    <div className="flex items-center gap-3 border-t border-border/60 pt-5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-mid to-primary text-sm font-extrabold text-primary-foreground shadow-md ring-2 ring-white" aria-hidden="true">
                        {initials(s.name)}
                      </div>
                      <div className="min-w-0">
                        <EditableText as="p" edit={edit} field={`list:items:${i}:name`} className="truncate text-sm font-bold text-foreground">{s.name}</EditableText>
                        <EditableText as="p" edit={edit} field={`list:items:${i}:role`} className="truncate text-xs text-muted-foreground">{[s.role, s.location].filter(Boolean).join(" · ")}</EditableText>
                      </div>
                    </div>
                  </EditableItem>
                </div>
              ))}
            </div>
          </div>

          {canSlide && (
            <div className="mt-6 flex items-center justify-center gap-4">
              <button type="button" onClick={prev} aria-label="Previous story" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-all duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 max-md:h-11 max-md:w-11">
                <ChevronLeft size={18} />
              </button>
              <div className="flex gap-2">
                {Array.from({ length: maxIndex + 1 }).map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={`Show stories from ${i + 1}`}
                    aria-current={i === safe ? "true" : undefined}
                    className={`relative h-2.5 rounded-full transition-all duration-300 before:absolute before:-inset-x-1.5 before:-inset-y-4 before:content-[""] ${i === safe ? "w-8 bg-primary" : "w-2.5 bg-primary/25 hover:bg-primary/50"}`}
                  />
                ))}
              </div>
              <button type="button" onClick={next} aria-label="Next story" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-all duration-300 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 max-md:h-11 max-md:w-11">
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </div>
      </Container>
    </section>
  );
}
