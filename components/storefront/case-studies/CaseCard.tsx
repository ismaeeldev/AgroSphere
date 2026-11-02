import Link from "next/link";
import { MapPin } from "lucide-react";
import type { CaseCard as CaseCardData } from "@/lib/storefront/case-studies";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Module 10.2 - one case-study card (grid and Similar Cases). A single link, no nested controls.
// Before | After pair side by side, crop/location, and the yieldIncrease headline stat.
export function CaseCard({ study, compact = false }: { study: CaseCardData; compact?: boolean }) {
  return (
    <Link
      href={`/case-studies/${study.id}`}
      className={`group flex h-full flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-sm transition-shadow duration-300 hover:shadow-lg ${FOCUS_RING}`}
    >
      <div className="relative grid grid-cols-2 gap-px bg-border">
        {[
          { src: study.beforeImage, label: "Before" },
          { src: study.afterImage, label: "After" },
        ].map(({ src, label }) => (
          <div key={label} className={`relative overflow-hidden bg-muted ${compact ? "aspect-square" : "aspect-[4/5]"}`}>
            {src && (
              // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote (Cloudinary); next.config has no remotePatterns
              <img src={src} alt={`${label}: ${study.title}`} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 motion-reduce:transition-none motion-reduce:group-hover:scale-100 group-hover:scale-105 motion-reduce:transform-none" />
            )}
            <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
              {label}
            </span>
          </div>
        ))}
      </div>
      <div className={`flex flex-1 flex-col gap-2 ${compact ? "p-3" : "p-5"}`}>
        {study.yieldIncrease && (
          <p className={`${compact ? "text-xl" : "text-2xl"} font-bold text-success`}>
            {study.yieldIncrease} <span className="text-xs font-medium text-muted-foreground">yield</span>
          </p>
        )}
        <h3 className={`${compact ? "text-sm" : "text-lg"} font-semibold leading-snug`}>{study.title}</h3>
        {!compact && study.problem && <p className="line-clamp-2 text-sm text-muted-foreground">{study.problem}</p>}
        <p className="mt-auto flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {study.location} &middot; {study.crop}
          </span>
        </p>
      </div>
    </Link>
  );
}
