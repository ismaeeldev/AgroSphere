import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one filter strip every list uses: search + selects + dates in a single raised, hairline panel with
 * labelled fields. `FilterField` gives each control the same small caption above it (a real <label> when
 * `htmlFor` is passed, otherwise a visual caption and the control carries its own aria-label).
 */
export function FilterBar({ children, className, "aria-label": ariaLabel = "Filters" }: { children: ReactNode; className?: string; "aria-label"?: string }) {
  return (
    <div role="group" aria-label={ariaLabel} className={cn("flex flex-wrap items-end gap-x-3 gap-y-3 rounded-xl border bg-card p-3 shadow-xs", className)}>
      {children}
    </div>
  );
}

export function FilterField({ label, htmlFor, children, className, grow = false, half = false }: { label: string; htmlFor?: string; children: ReactNode; className?: string; grow?: boolean; /** Two per row below sm (dates, short selects). */ half?: boolean }) {
  const cap = "text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground";
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", grow ? "w-full sm:min-w-56 sm:flex-1" : half ? "w-[calc(50%-0.375rem)] sm:w-auto" : "w-full sm:w-auto", "max-sm:[&_[data-slot=select-trigger]]:w-full", className)}>
      {htmlFor ? <label htmlFor={htmlFor} className={cap}>{label}</label> : <span className={cap} aria-hidden="true">{label}</span>}
      {children}
    </div>
  );
}

/** Trailing slot of a FilterBar (Clear / Export), aligned to the controls' baseline. */
export function FilterBarActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex items-center gap-2 sm:ml-auto", className)}>{children}</div>;
}
