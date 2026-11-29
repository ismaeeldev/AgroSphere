"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface ChecklistItem {
  key: string;
  label: string;
  description?: string;
  done: boolean;
  href?: string;
  actionLabel?: string;
}

/** Pure: how many items are done and the next one to do (first not-done, in order). */
export function checklistProgress(items: ChecklistItem[]): { done: number; total: number; percent: number; next: ChecklistItem | null } {
  const done = items.filter((i) => i.done).length;
  const total = items.length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100), next: items.find((i) => !i.done) ?? null };
}

/** Collapsible getting-started card: progress bar, ordered steps, one primary link for the next step. Presentational (state comes from props). */
export function OnboardingChecklist({ items, title = "Get your store ready", defaultOpen = true }: { items: ChecklistItem[]; title?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  const { done, total, percent, next } = checklistProgress(items);
  return (
    <section aria-label={title} data-testid="onboarding-checklist" className="rounded-xl border bg-card text-card-foreground">
      <div className="flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-heading text-sm font-semibold tracking-tight">{title}</h2>
            <span className="text-xs tabular-nums text-muted-foreground">{done} of {total} done</span>
          </div>
          <Progress value={percent} aria-label={`${title}: ${percent}% complete`} />
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={open ? "Hide checklist steps" : "Show checklist steps"}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md outline-none transition-colors duration-[var(--dur-fast)] hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
        >
          <ChevronDown className={cn("size-4 transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)] motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div className={cn("grid transition-[grid-template-rows] duration-[var(--dur-base)] ease-[var(--ease-out)] motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="min-h-0 overflow-hidden" inert={!open || undefined}>
          <ol id={listId} className="divide-y border-t">
            {items.map((item) => {
              const isNext = next?.key === item.key;
              return (
                <li key={item.key} data-done={item.done ? "true" : "false"} className="flex items-start gap-3 px-4 py-3">
                  <span
                    aria-hidden="true"
                    className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border", item.done ? "border-primary-ink bg-primary-ink text-primary-foreground" : "border-border")}
                  >
                    {item.done && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm font-medium", item.done && "text-muted-foreground line-through")}>
                      {item.label}
                      <span className="sr-only">{item.done ? " (done)" : " (to do)"}</span>
                    </p>
                    {item.description && !item.done && <p className="text-xs text-muted-foreground">{item.description}</p>}
                  </div>
                  {item.href && !item.done && (
                    <Link
                      href={item.href}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-9",
                        isNext ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border bg-background hover:bg-muted"
                      )}
                    >
                      {item.actionLabel ?? "Start"}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
