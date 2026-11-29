"use client";

import { useState, type KeyboardEvent } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { clampStep, stepBy } from "@/components/dashboard/ui/form-logic";
import { shellClass, type FieldControlProps } from "@/components/dashboard/ui/Field";

/**
 * Number stepper exposed as a spinbutton. Keys: ArrowUp/Down step, PageUp/Down step x10, Home/End jump to min/max.
 * Typing is free-form; the value is clamped and snapped to the step grid on blur or Enter. The +/- buttons are
 * pointer affordances (tabindex -1: the keyboard has the spinbutton), 44px on touch.
 */
export function Stepper({ value, onValueChange, min, max, step = 1, unit, disabled, className, label, ...aria }: Partial<FieldControlProps> & {
  value: number; onValueChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean; className?: string; label: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  const commit = (raw: string) => {
    setDraft(null);
    const n = Number(raw.replace(",", "."));
    if (raw.trim() === "" || !Number.isFinite(n)) return;
    onValueChange(clampStep(n, { min, max, step }));
  };
  const move = (dir: 1 | -1, big = false) => { setDraft(null); onValueChange(stepBy(value, dir, { min, max, step, big })); };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const k = e.key;
    if (k === "ArrowUp" || k === "ArrowDown") { e.preventDefault(); move(k === "ArrowUp" ? 1 : -1); }
    else if (k === "PageUp" || k === "PageDown") { e.preventDefault(); move(k === "PageUp" ? 1 : -1, true); }
    else if (k === "Home" && min !== undefined) { e.preventDefault(); setDraft(null); onValueChange(min); }
    else if (k === "End" && max !== undefined) { e.preventDefault(); setDraft(null); onValueChange(max); }
    else if (k === "Enter" && draft !== null) { e.preventDefault(); commit(draft); }
  };
  const atMin = min !== undefined && value <= min;
  const atMax = max !== undefined && value >= max;
  const btn = "relative inline-flex size-11 shrink-0 items-center justify-center text-muted-foreground outline-none transition-colors duration-(--dur-fast) hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-foreground/10 disabled:pointer-events-none disabled:opacity-40 md:size-9 motion-reduce:transition-none";
  return (
    <div data-fk data-invalid={aria["aria-invalid"] ? "" : undefined} data-disabled={disabled ? "" : undefined} className={cn(shellClass, "inline-flex w-auto max-w-full overflow-hidden", className)}>
      <button type="button" tabIndex={-1} aria-label={`Decrease ${label}`} disabled={disabled || atMin} onClick={() => move(-1)} className={btn}><Minus className="size-4" aria-hidden="true" /></button>
      <input
        id={aria.id}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-invalid={aria["aria-invalid"]}
        aria-describedby={aria["aria-describedby"]}
        aria-required={aria["aria-required"]}
        aria-label={aria.id ? undefined : label}
        disabled={disabled}
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null) commit(draft); }}
        onKeyDown={onKeyDown}
        className="min-h-11 w-16 min-w-0 border-x bg-transparent px-1 text-center text-base tabular-nums focus-visible:outline-none md:min-h-9 md:text-sm"
      />
      {unit && <span className="px-2 text-sm text-muted-foreground" aria-hidden="true">{unit}</span>}
      <button type="button" tabIndex={-1} aria-label={`Increase ${label}`} disabled={disabled || atMax} onClick={() => move(1)} className={btn}><Plus className="size-4" aria-hidden="true" /></button>
    </div>
  );
}
