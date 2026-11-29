"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldError } from "@/components/dashboard/ui/Field";
import { MULTIPLIER_MAX, MULTIPLIER_MIN, parseMultiplier } from "@/lib/dosage/shared";

/** Returns the inline error for a raw multiplier field value, or null when it is valid. */
export function multiplierError(raw: string): string | null {
  const r = parseMultiplier(raw);
  return r.ok ? null : r.message;
}

interface MultiplierInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Show the error once the user has interacted (or tried to submit). */
  showError: boolean;
  className?: string;
  ariaLabel?: string;
}

// Module 9.3 - shared by the crop dialog and the severity rows. The native min/max/step are a
// convenience only; the exact inline message and the red border come from parseMultiplier, the
// same function the API routes run as the authoritative check.
export function MultiplierInput({ id, value, onChange, showError, className, ariaLabel }: MultiplierInputProps) {
  const error = showError ? multiplierError(value) : null;
  return (
    <div className="flex flex-col gap-1">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={MULTIPLIER_MIN}
        max={MULTIPLIER_MAX.toFixed(1)}
        step="0.1"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          "rounded-xl border-border/80 font-mono text-sm font-semibold tabular-nums shadow-2xs transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none",
          error && "border-destructive",
          className
        )}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}
