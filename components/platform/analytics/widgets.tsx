import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ArrowUpRight } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DefinitionTip } from "@/components/platform/ui/DefinitionTip";

// Module 13.2 - presentational pieces (server-renderable). Fixed heights keep skeleton and content the same size.
export const TILE_H = "min-h-52";

export function TileSkeleton({ className }: { className?: string }) {
  return (
    <Card className={cn(TILE_H, "rounded-xl border-border/80 py-0 shadow-2xs", className)} aria-busy="true">
      <CardContent className="flex h-full flex-col justify-between gap-3 p-5">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-36" />
        </div>
        <div className="space-y-1.5 border-t border-border/50 pt-2.5">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      </CardContent>
    </Card>
  );
}
export function ChartSkeleton({ className, h = "h-64" }: { className?: string; h?: string }) {
  return <Card className={cn("rounded-xl border-border/80 shadow-2xs", className)} aria-busy="true"><CardHeader><Skeleton className="h-4 w-40" /></CardHeader><CardContent><Skeleton className={cn(h, "w-full")} /></CardContent></Card>;
}

export function WidgetError({ title, retryHref, className }: { title: string; retryHref: string; className?: string }) {
  return (
    <Card className={cn(TILE_H, "rounded-xl border-border/80 py-0 shadow-2xs", className)}>
      <CardContent className="flex flex-col gap-2 p-5" role="alert">
        <p className="text-sm font-medium">{title}</p>
        <p className="flex items-center gap-1.5 text-sm text-destructive"><AlertTriangle className="size-4" aria-hidden="true" />Could not load this data. Try again.</p>
        <Link href={retryHref} className="inline-flex min-h-11 w-fit items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Retry</Link>
      </CardContent>
    </Card>
  );
}

export function Tile({ title, value, sub, href, badge, className, linkLabel = "View tenants", definition }: { definition?: string; title: string; value: ReactNode; sub?: ReactNode; href?: string; badge?: ReactNode; className?: string; linkLabel?: string }) {
  const body = (
    <CardContent className="flex h-full flex-col justify-between gap-3 p-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-medium leading-snug text-muted-foreground">{title}</p>
          <div className="flex shrink-0 items-center gap-1.5">
            {badge}
            {href ? (
              <span className="inline-flex size-6 items-center justify-center rounded-md border border-border/70 bg-muted/40 text-muted-foreground transition-colors group-hover:border-foreground/25 group-hover:bg-foreground group-hover:text-background">
                <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.25 group-hover:-translate-y-0.25 motion-reduce:transition-none" aria-hidden="true" />
              </span>
            ) : null}
          </div>
        </div>
        <p className="break-words font-heading text-[1.75rem] font-semibold leading-tight tracking-tight text-foreground tabular-nums">
          {typeof value === "number" ? (Number.isFinite(value) ? value.toLocaleString("en-US") : "0") : value}
        </p>
      </div>
      {sub ? (
        <div className="border-t border-border/60 pt-2.5">
          <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">{sub}</p>
        </div>
      ) : null}
      {definition ? <p className="sr-only">{definition}</p> : null}
    </CardContent>
  );
  return (
    <Card
      className={cn(
        TILE_H,
        "relative rounded-xl border-border/80 bg-card py-0 shadow-2xs transition-all duration-150",
        href && "group hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-sm motion-reduce:hover:translate-y-0",
        className
      )}
    >
      {href ? <Link href={href} className="block h-full min-h-11 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}<span className="sr-only">{linkLabel}</span></Link> : body}
      {definition ? <DefinitionTip label={title} definition={definition} className="absolute end-2 bottom-2 inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" /> : null}
    </Card>
  );
}

export function FilterLinks({ label, items, activeKey }: { label: string; items: { key: string; label: string; href: string }[]; activeKey: string }) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border/80 bg-muted/50 p-1">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === activeKey ? "page" : undefined} scroll={false}
          className={cn("inline-flex min-h-9 items-center rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", i.key === activeKey ? "bg-background text-foreground shadow-2xs ring-1 ring-border/70" : "text-muted-foreground hover:bg-background/60 hover:text-foreground")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function RankCell({ rank }: { rank: number }) {
  return <span className={cn("tabular-nums", rank <= 3 ? "inline-flex size-6 items-center justify-center rounded-md bg-warning/20 border border-warning/50 text-xs font-bold text-foreground" : "inline-flex size-6 items-center justify-center text-xs font-medium text-muted-foreground")}>{rank}</span>;
}
