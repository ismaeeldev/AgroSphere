"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// Storefront accordion row. Opens and closes with a smooth height + fade (CSS grid rows 0fr <-> 1fr: no JavaScript measuring, no jump, no
// layout shift beyond the panel growing). Accessible: a real <button aria-expanded aria-controls> and a labelled region; a closed panel is
// `inert` so its links/buttons can't be tabbed into while invisible. All panels show when printed (the "Print safety sheet" output stays complete).
// Reduced motion: no animation, instant.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function Collapsible({
  title,
  defaultOpen = false,
  children,
  className,
  variant = "row",
}: {
  title: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  /** "row": a divider-separated row (product information). "card": a bordered card (the volume-pricing dropdown). */
  variant?: "row" | "card";
}) {
  const [open, setOpen] = useState(defaultOpen);
  const uid = useId();
  const panelId = `${uid}-panel`;
  const buttonId = `${uid}-button`;
  const card = variant === "card";
  return (
    <div className={cn(card ? "w-full rounded-2xl border border-border bg-card text-card-foreground" : "border-b border-border", className)} data-open={open ? "true" : "false"}>
      <h3 className="m-0 text-inherit">
        <button
          id={buttonId}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            "flex w-full cursor-pointer items-center justify-between gap-4 text-left font-semibold text-foreground transition-colors duration-200 hover:text-primary-ink motion-reduce:transition-none",
            card ? "min-h-12 rounded-2xl px-4 py-3 text-base" : "min-h-14 rounded-md py-4 text-lg",
            FOCUS_RING,
          )}
        >
          <span className="min-w-0">{title}</span>
          <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-300 ease-out motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
        </button>
      </h3>
      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        // `inert` keeps a closed panel out of the tab order and the accessibility tree (React 19 supports the boolean attribute).
        inert={!open || undefined}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none print:!grid-rows-[1fr] print:!opacity-100",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cn(card ? "px-4 pb-4" : "pb-5", "text-base leading-relaxed text-muted-foreground")}>{children}</div>
        </div>
      </div>
    </div>
  );
}
