import { cn } from "@/lib/utils";

export type EmptyIllustrationKind = "stack" | "search" | "chart";

/** Small spot illustrations for empty states. Token colours only (currentColor tints), so they follow tenant brand and dark mode. Decorative: aria-hidden. */
export function EmptyIllustration({ kind, className }: { kind: EmptyIllustrationKind; className?: string }) {
  return (
    <svg viewBox="0 0 120 96" fill="none" aria-hidden="true" focusable="false" data-illustration={kind} className={cn("h-24 w-30 text-primary-ink", className)}>
      <ellipse cx="60" cy="86" rx="38" ry="5" className="fill-foreground/10" />
      {kind === "stack" && (
        <>
          <rect x="22" y="48" width="76" height="30" rx="8" className="fill-card stroke-border" strokeWidth="1.5" />
          <rect x="16" y="32" width="88" height="30" rx="8" className="fill-card stroke-border" strokeWidth="1.5" />
          <rect x="28" y="14" width="64" height="30" rx="8" className="fill-primary-ink/10 stroke-primary-ink/50" strokeWidth="1.5" />
          <path d="M42 29h36" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M30 47h14M30 63h22" className="stroke-muted-foreground/50" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {kind === "search" && (
        <>
          <rect x="18" y="16" width="64" height="52" rx="8" className="fill-card stroke-border" strokeWidth="1.5" />
          <path d="M30 32h40M30 44h26" className="stroke-muted-foreground/50" strokeWidth="2" strokeLinecap="round" />
          <circle cx="78" cy="56" r="17" className="fill-primary-ink/10 stroke-primary-ink/60" strokeWidth="2" />
          <path d="M90 68l12 12" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </>
      )}
      {kind === "chart" && (
        <>
          <rect x="16" y="14" width="88" height="60" rx="8" className="fill-card stroke-border" strokeWidth="1.5" />
          <path d="M28 64V48M44 64V38M60 64V52M76 64V30" className="stroke-primary-ink/35" strokeWidth="7" strokeLinecap="round" />
          <path d="M26 44l20-14 16 10 28-24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 6" />
        </>
      )}
    </svg>
  );
}
