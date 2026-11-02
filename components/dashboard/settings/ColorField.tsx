"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { CONTRAST_COPY, contrastVerdict, expandHex } from "@/lib/theme/contrast";
import { isHexColor } from "@/lib/cms/shared";
import { FOCUS_RING } from "./cms-client";

// Module 9.6 color picker (extracted from BrandingEditor in 9.7 so the Dashboard appearance page
// reuses the identical hex validation + soft contrast warning). One implementation.
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function normalizeHexInput(raw: string): string {
  const t = raw.trim();
  return t === "" || t.startsWith("#") ? t : `#${t}`;
}

export function ColorField({
  label,
  hint,
  value,
  onChange,
  invalid,
  disabled = false,
  disabledNote,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
  /** Module 9.7: grayed, non-editable (the field is inheriting the Storefront value). */
  disabled?: boolean;
  disabledNote?: string;
}) {
  const debounced = useDebounced(value, 200);
  const verdict = contrastVerdict(debounced);
  const id = `color-${label.replace(/\s+/g, "-").toLowerCase()}`;
  const valid = isHexColor(value);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Popover>
          <PopoverTrigger
            disabled={disabled}
            aria-label={`Pick ${label.toLowerCase()}`}
            className={cn("size-11 shrink-0 rounded-md border outline-none md:size-9", FOCUS_RING, disabled && "cursor-not-allowed opacity-60")}
            style={{ backgroundColor: valid ? value : "transparent" }}
          />
          <PopoverContent className="w-56 space-y-3">
            <Label htmlFor={`${id}-native`} className="text-xs">
              Choose a color
            </Label>
            <input
              id={`${id}-native`}
              type="color"
              value={valid ? expandHex(value).toLowerCase() : "#000000"}
              onChange={(e) => onChange(e.target.value.toUpperCase())}
              className="h-24 w-full cursor-pointer rounded-md border bg-transparent p-1"
            />
            <Input
              aria-label={`${label} hex code`}
              value={value}
              onChange={(e) => onChange(normalizeHexInput(e.target.value))}
              maxLength={7}
              className="font-mono"
            />
          </PopoverContent>
        </Popover>
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(normalizeHexInput(e.target.value))}
          maxLength={7}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={invalid || !valid}
          aria-describedby={`${id}-msg`}
          className={cn("h-11 w-full max-w-32 font-mono md:h-8", !valid && "border-destructive focus-visible:ring-destructive/40")}
        />
      </div>
      <div id={`${id}-msg`} className="min-h-4" aria-live="polite">
        {disabled ? (
          <p className="text-xs text-muted-foreground">{disabledNote ?? hint}</p>
        ) : !valid ? (
          <p className="text-xs text-destructive">Invalid hex code</p>
        ) : verdict && verdict !== "ok" ? (
          <p className="text-xs text-warning">
            {CONTRAST_COPY[verdict]}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{hint}</p>
        )}
      </div>
    </div>
  );
}

