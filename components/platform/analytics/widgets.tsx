import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DefinitionTip } from "@/components/platform/ui/DefinitionTip";

// Module 13.2 - presentational pieces (server-renderable). Fixed heights keep skeleton and content the same size.
export const TILE_H = "min-h-32";

export function TileSkeleton({ className }: { className?: string }) {
  return <Card className={cn(TILE_H, className)} aria-busy="true"><CardContent className="space-y-3 p-4"><Skeleton className="h-4 w-24" /><Skeleton className="h-8 w-32" /><Skeleton className="h-3 w-40" /></CardContent></Card>;
}
export function ChartSkeleton({ className, h = "h-64" }: { className?: string; h?: string }) {
  return <Card className={className} aria-busy="true"><CardHeader><Skeleton className="h-4 w-40" /></CardHeader><CardContent><Skeleton className={cn(h, "w-full")} /></CardContent></Card>;
}

export function WidgetError({ title, retryHref, className }: { title: string; retryHref: string; className?: string }) {
  return (
    <Card className={cn(TILE_H, className)}>
      <CardContent className="flex flex-col gap-2 p-4" role="alert">
        <p className="text-sm font-medium">{title}</p>
        <p className="flex items-center gap-1.5 text-sm text-destructive"><AlertTriangle className="size-4" aria-hidden="true" />Could not load this data. Try again.</p>
        <Link href={retryHref} className="inline-flex min-h-11 w-fit items-center rounded-md border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Retry</Link>
      </CardContent>
    </Card>
  );
}

export function Tile({ title, value, sub, href, badge, className, linkLabel = "View tenants", definition }: { definition?: string; title: string; value: ReactNode; sub?: ReactNode; href?: string; badge?: ReactNode; className?: string; linkLabel?: string }) {
  const body = (
    <CardContent className="flex flex-col gap-1 p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{title}</p>{badge}</div>
      <p className="break-words text-2xl font-semibold tabular-nums">{typeof value === "number" ? (Number.isFinite(value) ? value.toLocaleString("en-US") : "0") : value}</p>
      {sub ? <p className="text-xs text-muted-foreground tabular-nums">{sub}</p> : null}
      {definition ? <p className="sr-only">{definition}</p> : null}
    </CardContent>
  );
  return (
    <Card className={cn(TILE_H, "relative", className)}>
      {href ? <Link href={href} className="block min-h-11 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}<span className="sr-only">{linkLabel}</span></Link> : body}
      {definition ? <DefinitionTip label={title} definition={definition} className="absolute end-1.5 bottom-1.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" /> : null}
    </Card>
  );
}

export function FilterLinks({ label, items, activeKey }: { label: string; items: { key: string; label: string; href: string }[]; activeKey: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === activeKey ? "page" : undefined} scroll={false}
          className={cn("inline-flex min-h-11 items-center rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", i.key === activeKey ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function RankCell({ rank }: { rank: number }) {
  return <span className={cn("tabular-nums", rank <= 3 ? "inline-flex min-w-8 justify-center rounded-md bg-warning px-1.5 text-lg font-bold text-warning-foreground" : "text-muted-foreground")}>{rank}</span>;
}
