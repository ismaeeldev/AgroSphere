import Link from "next/link";
import { MapPin } from "lucide-react";
import type { CaseCard as CaseCardData } from "@/lib/storefront/case-studies";
import { FadeImage } from "./FadeImage";
import { LinkPending } from "@/components/shared/LinkPending";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Module 10.2 - one case-study card (grid and Similar Cases). A single link, no nested controls.
// Before | After pair side by side, crop/location, and the yieldIncrease headline stat.
// Staggered entrance (first 9 cards, 60ms apart); the arbitrary-property classes are static strings so Tailwind keeps them.
const STAGGER = ["", "[animation-delay:60ms]", "[animation-delay:120ms]", "[animation-delay:180ms]", "[animation-delay:240ms]", "[animation-delay:300ms]", "[animation-delay:360ms]", "[animation-delay:420ms]", "[animation-delay:480ms]"];

export function CaseCard({ study, compact = false, as: Heading = "h3", index = 0 }: { study: CaseCardData; compact?: boolean; as?: "h2" | "h3"; index?: number }) {
  return (
    <Link
      href={`/case-studies/${study.id}`}
      aria-labelledby={`case-${study.id}-title`}
      aria-describedby={`case-${study.id}-meta`}
      className={`group relative isolate flex h-full flex-col rounded-2xl border bg-card text-card-foreground shadow-sm animate-in fade-in-0 slide-in-from-bottom-3 [animation-duration:500ms] [animation-fill-mode:backwards] motion-reduce:animate-none ${STAGGER[Math.min(index, STAGGER.length - 1)]} transform-gpu transition-[translate,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform hover:-translate-y-1.5 active:translate-y-0 after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-2xl after:opacity-0 after:shadow-[0_26px_48px_-20px_rgba(0,0,0,0.35)] after:transition-opacity after:duration-500 after:content-[""] hover:after:opacity-100 motion-reduce:transform-none ${FOCUS_RING}`}
    >
      <span className="pointer-events-none absolute right-3 top-3 z-10 rounded-full bg-background/90 p-1.5 shadow has-[[data-pending=true]]:opacity-100 [&:not(:has([data-pending=true]))]:hidden"><LinkPending className="h-4 w-4 text-primary-ink" /></span>
      <div className="relative grid grid-cols-2 gap-px overflow-hidden rounded-t-[calc(1rem-1px)] bg-border">
        {[
          { src: study.beforeImage, label: "Before" },
          { src: study.afterImage, label: "After" },
        ].map(({ src, label }) => (
          <div key={label} className={`relative overflow-hidden bg-muted ${compact ? "aspect-square" : "aspect-[4/5]"}`}>
            {src && <FadeImage src={src} className="h-full w-full object-cover transform-gpu will-change-transform duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06] motion-reduce:group-hover:scale-100" />}
            <span aria-hidden="true" className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
              {label}
            </span>
          </div>
        ))}
      </div>
      <div className={`flex flex-1 flex-col gap-2 ${compact ? "p-3" : "p-5"}`}>
        {study.yieldIncrease && (
          <p className={`${compact ? "text-xl" : "text-2xl"} font-bold text-success-ink`}>
            {study.yieldIncrease} <span className="text-xs font-medium text-muted-foreground">yield</span>
          </p>
        )}
        <Heading id={`case-${study.id}-title`} className={`${compact ? "text-sm" : "text-lg"} line-clamp-2 break-words font-semibold leading-snug`}>{study.title}</Heading>
        {!compact && study.problem && <p className="line-clamp-2 text-sm text-muted-foreground">{study.problem}</p>}
        <p id={`case-${study.id}-meta`} className="mt-auto flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {study.location} &middot; {study.crop}
          </span>
        </p>
      </div>
    </Link>
  );
}
