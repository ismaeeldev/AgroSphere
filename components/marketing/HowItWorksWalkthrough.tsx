"use client";

import { useState } from "react";
import { FadeImage } from "@/components/shared/FadeImage";
import { Store, LayoutDashboard, ScanLine, ArrowRight, CheckCircle2, type LucideIcon } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { BrowserFrame } from "@/components/marketing/BrowserFrame";
import { cn } from "@/lib/utils";

interface Stage {
  id: string;
  icon: LucideIcon;
  badge: string;
  headline: string;
  caption: string;
  bullets: string[];
  url: string;
  image: string;
  isBareMockup?: boolean;
}

const STAGES: Stage[] = [
  {
    id: "storefront",
    icon: Store,
    badge: "Stage 01 · Farmer Experience",
    headline: "Browse the living storefront",
    caption:
      "Every pesticide, fertilizer, and crop-protection product rendered in crisp detail — exactly what a farmer sees on their desktop or smartphone.",
    bullets: [
      "Custom branded domain & theme",
      "Instant inventory & active price tiering",
      "Real-time farmer ordering with instant checkout",
    ],
    url: "bayer.agrosphere.com",
    image: "/images/marketing/hero-storefront.webp",
  },
  {
    id: "dashboard",
    icon: LayoutDashboard,
    badge: "Stage 02 · Retailer Operations",
    headline: "Run the full business footprint",
    caption:
      "Orders, multi-location stock, customer ledger, and finance workflows unified in one lightning-fast, high-density dashboard.",
    bullets: [
      "Real-time ledger & automated credit terms",
      "Field officer territory & dispatch tracking",
      "Direct CSV exports & financial analytics",
    ],
    url: "admin.agrosphere.com/dashboard",
    image: "/images/marketing/dashboard-glimpse.webp",
  },
  {
    id: "diagnostics",
    icon: ScanLine,
    badge: "Stage 03 · AI Agronomy",
    headline: "Diagnose plant diseases instantly",
    caption:
      "A farmer photographs a leaf in the field. Our vision AI classifies the pathology, checks current stock, and recommends the approved treatment.",
    bullets: [
      "Computer-vision leaf pathology detection",
      "Direct link to in-stock curative sprays",
      "Dosage & dilution guidance by crop type",
    ],
    url: "bayer.agrosphere.com/diagnose",
    image: "/images/marketing/ai-diagnosis-glimpse.webp",
    isBareMockup: true,
  },
];

export function HowItWorksWalkthrough() {
  const [activeStage, setActiveStage] = useState(0);
  const current = STAGES[activeStage];

  return (
    <section className="relative overflow-hidden py-24 lg:py-32">
      {/* Background ambient lighting */}
      <div className="pointer-events-none absolute right-1/4 top-1/2 -z-10 h-[500px] w-[500px] -translate-y-1/2 rounded-full bg-secondary/8 blur-[120px]" />
      <div className="pointer-events-none absolute left-10 top-1/3 -z-10 h-80 w-80 rounded-full bg-secondary/10 blur-[100px]" />

      <Container>
        {/* Section Header */}
        <div className="mx-auto mb-16 max-w-3xl text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-secondary/30 bg-secondary/10 px-4 py-1.5 text-xs font-semibold tracking-wide uppercase text-secondary shadow-xs">
            <span className="size-1.5 rounded-full bg-secondary animate-pulse" />
            <span>Interactive Platform Walkthrough</span>
          </div>
          <h2 className="font-heading text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
            How AgroSphere powers your digital retail
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg max-w-2xl mx-auto">
            Click through each pillar to see how customer storefronts, back-office operations, and AI agronomy work as one unified system.
          </p>
        </div>

        {/* Tab Controls: Modern pill switches */}
        <div className="mx-auto mb-12 flex max-w-2xl items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card/80 p-2 shadow-xs backdrop-blur-md">
          {STAGES.map((s, idx) => {
            const Icon = s.icon;
            const isActive = activeStage === idx;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveStage(idx)}
                className={cn(
                  "group flex flex-1 items-center justify-center gap-2.5 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-200 cursor-pointer",
                  isActive
                    ? "bg-[#2E7D32] text-white shadow-md shadow-primary/20"
                    : "text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0 transition-transform duration-200 group-hover:scale-110",
                    isActive ? "text-white" : "text-muted-foreground"
                  )}
                />
                <span className="hidden sm:inline">{s.headline.replace("Browse the ", "").replace("Run the ", "").replace("Diagnose ", "")}</span>
                <span className="sm:hidden">0{idx + 1}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Showcase Frame & Story Block */}
        <div className="grid grid-cols-1 items-center gap-12 rounded-3xl border border-border/80 bg-card/60 p-6 shadow-xl backdrop-blur-xl sm:p-10 lg:grid-cols-12 lg:gap-14">
          {/* Left Column: Descriptive Content */}
          <div className="flex flex-col items-start lg:col-span-5">
            <span className="rounded-full border border-secondary/30 bg-secondary/10 px-3 py-1 font-mono text-xs font-semibold text-secondary">
              {current.badge}
            </span>

            <h3 className="font-heading mt-5 text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
              {current.headline}
            </h3>

            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              {current.caption}
            </p>

            <ul className="mt-6 flex flex-col gap-3">
              {current.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 text-sm text-foreground/90">
                  <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-[#2E7D32]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            <div className="mt-8 flex items-center gap-4">
              <button
                type="button"
                onClick={() => setActiveStage((prev) => (prev + 1) % STAGES.length)}
                className="group inline-flex items-center gap-2 rounded-xl bg-muted px-4 py-2 text-sm font-semibold text-foreground transition-all duration-200 hover:bg-secondary/15 hover:text-secondary cursor-pointer"
              >
                <span>Next Feature</span>
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
              </button>
              <span className="text-xs font-mono text-muted-foreground">
                0{activeStage + 1} / 0{STAGES.length}
              </span>
            </div>
          </div>

          {/* Right Column: Visual Stage Frame with Smooth Crossfade */}
          <div className="relative aspect-[3/2] w-full overflow-hidden rounded-2xl border border-border/80 bg-background/50 shadow-2xl lg:col-span-7">
            {STAGES.map((s, idx) => {
              const isSelected = activeStage === idx;
              return (
                <div
                  key={s.id}
                  className={cn(
                    "absolute inset-0 transition-all duration-500 ease-out",
                    isSelected
                      ? "opacity-100 scale-100 pointer-events-auto"
                      : "opacity-0 scale-[0.98] pointer-events-none"
                  )}
                >
                  {s.isBareMockup ? (
                    <div className="relative size-full p-4 flex items-center justify-center bg-gradient-to-br from-secondary/5 via-background to-background">
                      <FadeImage
                        src={s.image}
                        alt={s.headline}
                        fill
                        sizes="(min-width: 1024px) 50vw, 100vw"
                        className="rounded-xl object-contain shadow-2xl"
                      />
                    </div>
                  ) : (
                    <BrowserFrame url={s.url} className="size-full border-none shadow-none rounded-none">
                      <FadeImage
                        src={s.image}
                        alt={s.headline}
                        fill
                        sizes="(min-width: 1024px) 50vw, 100vw"
                        className="object-cover"
                      />
                    </BrowserFrame>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </Container>
    </section>
  );
}
