import { cn } from "@/lib/utils";

// Shared browser-chrome mockup frame used by BOTH the Hero (tilted) and the How-It-Works
// walkthrough (flat, mid-scroll-interaction) — never build a second frame implementation, per
// 4.2's Master Prompt step 5. Purely a static chrome wrapper: it owns no cross-fade/animation
// logic itself — callers that need stage transitions (the walkthrough) own that timeline and
// tween this component's own wrapper opacity from the outside.
export function BrowserFrame({
  url,
  children,
  tilt = false,
  className,
}: {
  url: string;
  children: React.ReactNode;
  tilt?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-2xl backdrop-blur-xl transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-500",
        tilt && "transform-gpu transition-transform duration-700 hover:[transform:perspective(1200px)_rotateY(-1deg)_rotate(0deg)_scale(1.01)] [transform:perspective(1200px)_rotateY(-3.5deg)_rotate(-1.5deg)]",
        className
      )}
    >
      {/* Top subtle highlight reflection */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/20" />
      <div className="flex shrink-0 items-center gap-2 border-b border-border/70 bg-muted/40 px-4 py-3 backdrop-blur-md">
        <div className="flex gap-1.5">
          <span className="size-3 rounded-full bg-[#ff5f56]/90 shadow-sm" />
          <span className="size-3 rounded-full bg-[#ffbd2e]/90 shadow-sm" />
          <span className="size-3 rounded-full bg-[#27c93f]/90 shadow-sm" />
        </div>
        <div className="mx-auto flex max-w-sm flex-1 items-center justify-center gap-1.5 rounded-lg border border-border/40 bg-background/80 px-4 py-1 text-xs font-mono text-muted-foreground shadow-xs">
          <span className="size-1.5 rounded-full bg-secondary animate-pulse" />
          <span>https://{url}</span>
        </div>
        <div className="w-10" />
      </div>
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>
  );
}
