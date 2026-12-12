"use client";

import { useId, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { describedBy, FieldError, FieldHint } from "@/components/dashboard/ui/Field";

/** Row = the whole label is the 44px hit target; control on the left (checkbox) or right (switch), text wraps. */
const rowClass = "flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-lg px-1 py-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60";

export function CheckboxField({ label, hint, error, checked, defaultChecked, onCheckedChange, disabled, name, className }: {
  label: ReactNode; hint?: ReactNode; error?: ReactNode; checked?: boolean; defaultChecked?: boolean; onCheckedChange?: (v: boolean) => void; disabled?: boolean; name?: string; className?: string;
}) {
  const uid = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={`${uid}-c`} className={rowClass}>
        <Checkbox id={`${uid}-c`} name={name} checked={checked} defaultChecked={defaultChecked} onCheckedChange={onCheckedChange} disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={describedBy(hint ? `${uid}-h` : null, error ? `${uid}-e` : null)} className="mt-0.5" />
        <span className="min-w-0 text-sm font-medium leading-snug [overflow-wrap:anywhere]">{label}</span>
      </label>
      {hint && <FieldHint id={`${uid}-h`} className="-mt-1.5 mb-1 ps-8">{hint}</FieldHint>}
      <FieldError id={`${uid}-e`} className="ps-8">{error}</FieldError>
    </div>
  );
}

export function SwitchField({ label, hint, checked, defaultChecked, onCheckedChange, disabled, loading, className }: {
  label: ReactNode; hint?: ReactNode; checked?: boolean; defaultChecked?: boolean; onCheckedChange?: (v: boolean) => void; disabled?: boolean; loading?: boolean; className?: string;
}) {
  const uid = useId();
  return (
    <label className={cn(rowClass, "justify-between", className)}>
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-snug [overflow-wrap:anywhere]">{label}</span>
        {hint && <span className="mt-0.5 block text-sm text-muted-foreground [overflow-wrap:anywhere]" id={`${uid}-h`}>{hint}</span>}
      </span>
      <Switch checked={checked} defaultChecked={defaultChecked} onCheckedChange={onCheckedChange} disabled={disabled || loading} aria-busy={loading || undefined} aria-describedby={hint ? `${uid}-h` : undefined} className="mt-0.5" />
    </label>
  );
}

export interface RadioOption { value: string; label: ReactNode; hint?: ReactNode; disabled?: boolean }

/**
 * Native radios (arrow keys, roving selection and form posting from the browser) in a labelled group. `data-invalid`
 * on the radiogroup is what focusFirstInvalid looks for, since individual radios are not the invalid element.
 */
export function RadioGroup({ legend, name, options, value, onValueChange, hint, error, required, disabled, orientation = "vertical", className }: {
  legend: ReactNode; name: string; options: readonly RadioOption[]; value: string | null; onValueChange: (v: string) => void; hint?: ReactNode; error?: ReactNode; required?: boolean; disabled?: boolean; orientation?: "vertical" | "horizontal"; className?: string;
}) {
  const uid = useId();
  return (
    <fieldset
      role="radiogroup"
      aria-required={required || undefined}
      aria-describedby={describedBy(hint ? `${uid}-h` : null, error ? `${uid}-e` : null)}
      data-invalid={error ? "" : undefined}
      disabled={disabled}
      className={cn("group min-w-0 space-y-1.5 border-0 p-0", className)}
    >
      <legend className="mb-1 text-sm font-medium leading-snug [overflow-wrap:anywhere]">
        {legend}
        {required && (<><span className="text-destructive" aria-hidden="true"> *</span><span className="sr-only"> (required)</span></>)}
      </legend>
      <div className={cn("flex gap-x-4", orientation === "vertical" ? "flex-col" : "flex-row flex-wrap")}>
        {options.map((o) => {
          const id = `${uid}-${o.value}`;
          return (
            <label key={o.value} htmlFor={id} className={rowClass}>
              <input
                id={id}
                type="radio"
                name={name}
                value={o.value}
                checked={value === o.value}
                disabled={o.disabled}
                onChange={() => onValueChange(o.value)}
                className="mt-0.5 grid size-4 shrink-0 cursor-pointer appearance-none place-content-center rounded-full border border-input bg-transparent outline-none transition-colors duration-(--dur-fast) before:size-2 before:scale-0 before:rounded-full before:bg-primary-foreground before:transition-transform before:duration-(--dur-fast) checked:border-primary-ink checked:bg-primary checked:before:scale-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed group-data-[invalid]:border-destructive group-data-[invalid]:ring-3 group-data-[invalid]:ring-destructive/20 forced-colors:checked:border-[Highlight] forced-colors:checked:before:bg-[HighlightText] motion-reduce:transition-none motion-reduce:before:transition-none dark:bg-input/30"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium leading-snug [overflow-wrap:anywhere]">{o.label}</span>
                {o.hint && <span className="mt-0.5 block text-sm text-muted-foreground [overflow-wrap:anywhere]">{o.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {hint && <FieldHint id={`${uid}-h`}>{hint}</FieldHint>}
      <FieldError id={`${uid}-e`}>{error}</FieldError>
    </fieldset>
  );
}
