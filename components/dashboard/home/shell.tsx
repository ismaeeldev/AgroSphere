import Link from "next/link";
import type { ReactNode } from "react";
import { AlertCircle, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { RetryButton } from "./RetryButton";

// Module 12.6 - shared widget chrome. Every widget card (loaded, skeleton, error) uses the SAME fixed
// height class so a streaming Suspense swap or a failing widget causes zero layout shift.
export const WIDGET_HEIGHT = "min-h-28 sm:min-h-40";
export const LINK_FOCUS =
  "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Whole-number formatting for counts (1,234,567); never NaN. */
export function formatCount(n: number): string {
  return new Intl.NumberFormat("en-US").format(Number.isFinite(n) ? n : 0);
}

/** Calendar day in the store timezone ("14 Nov 2026"); "-" for an unparseable value. */
export function formatDay(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: timeZone || "UTC" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(d);
  }
}

export function formatMinor(minor: number, currency: string): string {
  const amount = (Number.isFinite(minor) ? minor : 0) / 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function WidgetCard({
  title,
  href,
  linkLabel,
  tone = "default",
  icon: Icon,
  className,
  children,
}: {
  className?: string;
  title: string;
  href?: string;
  linkLabel?: string;
  tone?: "default" | "destructive";
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Card
      className={cn(
        "group/widget flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-card/90 p-4.5 shadow-2xs backdrop-blur-xs transition-[border-color,box-shadow] duration-200 hover:border-border hover:shadow-xs motion-reduce:transition-none sm:p-5",
        WIDGET_HEIGHT,
        tone === "destructive" && "border-destructive/30 bg-destructive/5 ring-1 ring-destructive/20",
        className
      )}
      role="group"
      aria-label={title}
    >
      <div className="flex min-h-8 items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {Icon && (
            <span aria-hidden="true" className={cn("flex size-7 shrink-0 items-center justify-center rounded-md ring-1 ring-inset", tone === "destructive" ? "bg-destructive/10 text-destructive ring-destructive/20" : "bg-muted/70 text-muted-foreground ring-border/50 group-hover/widget:text-primary-ink")}>
              <Icon className="size-3.5" />
            </span>
          )}
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
        </div>
        {href ? (
          <Link
            href={href}
            aria-label={linkLabel ?? `Open ${title}`}
            className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground motion-reduce:transition-none", LINK_FOCUS)}
          >
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
    </Card>
  );
}

export function WidgetError({ title }: { title: string }) {
  return (
    <Card className={cn("flex flex-col gap-2 rounded-xl border border-destructive/20 bg-card/90 p-4.5 shadow-2xs sm:p-5", WIDGET_HEIGHT)} role="group" aria-label={title}>
      <h2 className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
      <p role="alert" className="flex items-start gap-2 text-xs text-destructive">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>This card could not load. The rest of your dashboard is unaffected.</span>
      </p>
      <RetryButton />
    </Card>
  );
}

export function WidgetSkeleton({ title, className }: { title?: string; className?: string }) {
  return (
    <Card className={cn("flex flex-col gap-2 rounded-xl border border-border/80 bg-card/90 p-4.5 shadow-2xs sm:p-5", WIDGET_HEIGHT, className)} role="group" aria-busy="true" aria-label={title ? `${title} loading` : "Loading"}>
      <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
        <div className="h-3.5 w-24 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="size-5 animate-pulse rounded-md bg-muted/60 motion-reduce:animate-none" />
      </div>
      <div className="h-7 w-32 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="mt-auto h-3 w-40 animate-pulse rounded bg-muted/60 motion-reduce:animate-none" />
    </Card>
  );
}

export const BIG_NUMBER = "font-heading text-3xl font-semibold tracking-tight tabular-nums text-foreground";

/** Run a widget query without putting JSX inside try/catch (react-hooks/error-boundaries). */
export async function attempt<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await fn() };
  } catch {
    return { ok: false };
  }
}
