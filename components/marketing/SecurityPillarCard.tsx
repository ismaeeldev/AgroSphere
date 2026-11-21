"use client";

import { Reveal } from "@/components/marketing/motion";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Scroll-reveal fade-up on entry, same whileInView/viewport convention CapabilitySection.tsx
// (4.3) established. Framer Motion honors prefers-reduced-motion via the root-level
// <MotionConfig reducedMotion="user"> in components/shared/MotionProvider.tsx (app/layout.tsx).
//
// Hover-lift matches the card-grid register already established on Pricing's tier cards
// (hover:-translate-y-1 hover:shadow-lg) — unlike About's single full-width callout (which
// deliberately skips a lift transform since there's only one of it on the page), this IS a
// multi-card grid where a "pick me"-style hover affordance is the right register.
//
// `icon` is a rendered element (e.g. <Shield className="..." />), not a component reference —
// a Server Component (the page) cannot pass a component TYPE as a prop into a Client Component
// (confirmed via a real runtime error: "Functions cannot be passed directly to Client
// Components"), so the icon must be resolved to a JSX element server-side before crossing that
// boundary, the same reason CapabilitySection.tsx never passes a bare LucideIcon type either.
export function SecurityPillarCard({
  icon,
  fullWidth,
  className,
  index,
  children,
}: {
  icon: React.ReactNode;
  fullWidth?: boolean;
  className?: string;
  index?: number;
  children: React.ReactNode;
}) {
  return (
    <Reveal className={cn(fullWidth && "md:col-span-2", className)}>
      {/* Double-bezel: tinted outer tray + inner core with concentric radius and inner highlight */}
      <div className="h-full rounded-[2rem] bg-secondary/[0.07] p-1.5 ring-1 ring-border/70">
      <Card className="mk-card group h-full overflow-hidden rounded-[calc(2rem-0.375rem)] border-0 p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_24px_48px_-32px_rgba(16,64,32,0.25)] sm:p-10">
        {typeof index === "number" && (
          <span aria-hidden="true" className="font-display absolute right-8 top-7 text-sm font-medium tabular-nums tracking-[0.2em] text-muted-foreground/60">
            {String(index + 1).padStart(2, "0")}
          </span>
        )}
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--secondary)_20%,transparent),transparent)] opacity-60 transition-opacity duration-500 group-hover:opacity-100" />
        <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-secondary/25 to-secondary/10 ring-1 ring-secondary/20 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110">
          {icon}
        </div>
        {children}
      </Card>
      </div>
    </Reveal>
  );
}
