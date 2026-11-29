"use client";

import { X } from "lucide-react";

export interface FilterChip {
  key: string;
  label: string;
  value: string;
}

/** Active filters as removable chips (each remove button names the filter), with a clear-all action. */
export function FilterChips({ chips, onRemove, onClearAll }: { chips: FilterChip[]; onRemove: (key: string) => void; onClearAll?: () => void }) {
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {chips.map((c) => (
        <li key={c.key}>
          <span className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary-ink/20 bg-primary-ink/[0.07] py-0.5 pl-3 pr-1 text-xs text-foreground">
            <span className="text-muted-foreground">{c.label}:</span> <span className="font-semibold">{c.value}</span>
            <button
              type="button"
              onClick={() => onRemove(c.key)}
              aria-label={`Remove filter ${c.label}: ${c.value}`}
              className="inline-flex size-11 items-center justify-center rounded-full outline-none transition-colors duration-150 hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:size-7"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        </li>
      ))}
      {onClearAll && chips.length > 1 && (
        <li>
          <button type="button" onClick={onClearAll} className="min-h-11 rounded-sm px-2 text-xs font-medium text-primary-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8">
            Clear all
          </button>
        </li>
      )}
    </ul>
  );
}
