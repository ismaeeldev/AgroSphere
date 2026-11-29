"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { formatMinor, moneyFormat, parseMinor, sanitizeMoneyTyping } from "@/components/dashboard/ui/form-logic";
import { shellClass, type FieldControlProps } from "@/components/dashboard/ui/Field";

/**
 * Money field. The value in and out is an INTEGER in minor units (cents), never a float: typed text is parsed by
 * string arithmetic (`parseMinor`), so 4.35 is exactly 435. Display follows `locale` separators; the currency symbol
 * is a fixed prefix so the caret never fights it. `onValueChange(minor | null, valid)`: null with valid=true means
 * empty, valid=false means the draft cannot be an amount (the parent should show "Enter a valid amount").
 */
export function CurrencyInput({ value, onValueChange, currency = "USD", locale = "en-US", allowNegative = false, disabled, className, placeholder, ...aria }: Partial<FieldControlProps> & {
  value: number | null; onValueChange: (minor: number | null, valid: boolean) => void; currency?: string; locale?: string; allowNegative?: boolean; disabled?: boolean; className?: string; placeholder?: string;
}) {
  const { fmt, symbol } = useMemo(() => {
    const nf = new Intl.NumberFormat(locale, { style: "currency", currency });
    const decimals = nf.resolvedOptions().maximumFractionDigits ?? 2;
    return { fmt: moneyFormat(locale, decimals), symbol: nf.formatToParts(0).find((p) => p.type === "currency")?.value ?? currency };
  }, [locale, currency]);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const shown = draft ?? (value === null ? "" : formatMinor(value, fmt));
  const isInvalid = invalid || aria["aria-invalid"] === true;
  return (
    <div data-fk data-invalid={isInvalid ? "" : undefined} data-disabled={disabled ? "" : undefined} className={cn(shellClass, "overflow-hidden", className)}>
      <span className="select-none ps-3 pe-1 text-sm text-muted-foreground" aria-hidden="true">{symbol}</span>
      <input
        id={aria.id}
        type="text"
        inputMode={fmt.decimals ? "decimal" : "numeric"}
        autoComplete="off"
        aria-invalid={isInvalid ? true : undefined}
        aria-describedby={aria["aria-describedby"]}
        aria-required={aria["aria-required"]}
        aria-label={aria.id ? undefined : `Amount in ${currency}`}
        disabled={disabled}
        placeholder={placeholder ?? formatMinor(0, fmt)}
        value={shown}
        onFocus={() => { setDraft(value === null ? "" : formatMinor(value, fmt)); setInvalid(false); }}
        onChange={(e) => {
          const text = sanitizeMoneyTyping(e.target.value, fmt, allowNegative);
          setDraft(text);
          if (text.trim() === "" || text === "-") { setInvalid(false); onValueChange(null, true); return; }
          const minor = parseMinor(text, fmt);
          setInvalid(minor === null);
          onValueChange(minor, minor !== null);
        }}
        onBlur={() => setDraft(null)}
        className="min-h-11 w-full min-w-0 bg-transparent py-1 pe-3 text-end text-base tabular-nums focus-visible:outline-none placeholder:text-muted-foreground md:min-h-9 md:text-sm"
      />
    </div>
  );
}
