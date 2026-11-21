"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type FaqAccordionItem = { id: string; question: ReactNode; answer: ReactNode };

/**
 * Marketing-only accordion. Height is animated through grid-template-rows (0fr -> 1fr), which is
 * layout-neutral (no measured pixel heights, no JS-driven height), so toggling does not cause a
 * content jump. All panels are rendered in the DOM; collapsed ones are hidden via the
 * data-state attribute (and `invisible`, so they leave the a11y/tab order once closed).
 */
export function FaqAccordion({
  items,
  single = false,
  className,
}: {
  items: FaqAccordionItem[];
  /** Single-open mode: opening one item closes the others. */
  single?: boolean;
  className?: string;
}) {
  const base = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(single ? [] : prev);
      if (prev.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div data-slot="faq-accordion" className={cn("divide-y divide-border", className)}>
      {items.map((item, i) => {
        const isOpen = open.has(item.id);
        const triggerId = `${base}-t-${i}`;
        const panelId = `${base}-p-${i}`;
        const state = isOpen ? "open" : "closed";
        return (
          <div key={item.id} data-state={state}>
            <h3 className="m-0">
              <button
                type="button"
                id={triggerId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(item.id)}
                className="flex min-h-12 w-full items-center justify-between gap-4 py-4 text-start font-sans text-base font-medium tracking-normal outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span>{item.question}</span>
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none",
                    isOpen && "rotate-180",
                  )}
                />
              </button>
            </h3>
            <div
              role="region"
              id={panelId}
              aria-labelledby={triggerId}
              data-state={state}
              className={cn(
                "grid transition-[grid-template-rows,visibility] duration-200 ease-out motion-reduce:transition-none",
                isOpen ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]",
              )}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="pb-4 text-sm text-muted-foreground">{item.answer}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
