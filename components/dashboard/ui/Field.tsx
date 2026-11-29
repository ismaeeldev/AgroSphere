"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Shared look for every kit control that is not already a ui/ primitive (combobox, stepper, currency, native select).
 * Same border, hover, focus ring and invalid treatment as ui/input, and a 44px target below md.
 * `data-fk` lets globals.css draw a real outline in forced-colors, where box-shadow rings disappear.
 */
export const controlClass =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-3 text-base shadow-xs outline-none transition-[border-color,box-shadow] duration-(--dur-fast) hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-60 min-h-11 md:min-h-9 motion-reduce:transition-none";

/** Same, for a wrapper that holds an inner borderless input (chips, prefix, stepper buttons): the ring follows focus-within. */
export const shellClass =
  "flex w-full min-w-0 items-center rounded-lg border border-input bg-transparent shadow-xs transition-[border-color,box-shadow] duration-(--dur-fast) hover:border-foreground/25 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background data-invalid:border-destructive data-invalid:ring-3 data-invalid:ring-destructive/20 dark:bg-input/30 dark:data-invalid:border-destructive/50 dark:data-invalid:ring-destructive/40 data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:bg-input/50 data-disabled:opacity-60 min-h-11 md:min-h-9 motion-reduce:transition-none";

export interface FieldControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
  "aria-required"?: true;
}

export function FieldHint({ id, children, className }: { id?: string; children: ReactNode; className?: string }) {
  return <p id={id} className={cn("text-pretty text-sm text-muted-foreground [overflow-wrap:anywhere]", className)}>{children}</p>;
}

/** Inline validation message: icon + text (never colour alone), role=alert so it is announced when it appears. */
export function FieldError({ id, children, className }: { id?: string; children?: ReactNode; className?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className={cn("flex items-start gap-1.5 text-pretty text-sm text-destructive [overflow-wrap:anywhere]", className)}>
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Ids and descriptor wiring for a control that is not rendered through <Field> (radio group, file drop...). */
export function describedBy(...ids: Array<string | false | null | undefined>): string | undefined {
  const s = ids.filter(Boolean).join(" ");
  return s || undefined;
}

/**
 * Label + control + hint + error. The control is a render prop so the wiring (id, aria-invalid, aria-describedby,
 * aria-required) is explicit and works for any control, wrapper or not:
 *   <Field label="Name" error={e}>{(p) => <Input {...p} />}</Field>
 * `pending` swaps the hint for a polite "checking" status (async validation) without shifting the label.
 */
export function Field({
  label, hint, error, pending, required, optional, labelAside, className, children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  pending?: ReactNode;
  required?: boolean;
  optional?: boolean;
  labelAside?: ReactNode;
  className?: string;
  children: (p: FieldControlProps) => ReactNode;
}) {
  const uid = useId();
  const id = `${uid}-c`;
  const hintId = `${uid}-h`;
  const errId = `${uid}-e`;
  const props: FieldControlProps = {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy(hint ? hintId : null, error ? errId : null),
    "aria-required": required ? true : undefined,
  };
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id} className="min-w-0 text-pretty leading-snug [overflow-wrap:anywhere]">
          {label}
          {required && (<><span className="text-destructive" aria-hidden="true"> *</span><span className="sr-only"> (required)</span></>)}
          {optional && !required && <span className="font-normal text-muted-foreground"> (optional)</span>}
        </Label>
        {labelAside}
      </div>
      {children(props)}
      {hint && <FieldHint id={hintId}>{hint}</FieldHint>}
      {pending && !error && (
        <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />{pending}
        </p>
      )}
      <FieldError id={errId}>{error}</FieldError>
    </div>
  );
}

/**
 * Focus handling for submit: call `requestFocus()` right after setting field errors; once React has committed the
 * aria-invalid attributes, the first invalid control inside `formRef` receives focus and is scrolled into view.
 */
export function useFocusFirstInvalid<T extends HTMLElement = HTMLFormElement>(): { formRef: RefObject<T | null>; requestFocus: () => void } {
  const formRef = useRef<T | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tick > 0) focusFirstInvalid(formRef.current);
  }, [tick]);
  const requestFocus = useCallback(() => setTick((n) => n + 1), []);
  return { formRef, requestFocus };
}

/** Focus the first `[aria-invalid=true]` control (a radiogroup focuses its checked or first radio). Returns it, or null. */
export function focusFirstInvalid(root: ParentNode | null): HTMLElement | null {
  const first = root?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled):not([aria-disabled="true"]), [role="radiogroup"][data-invalid]');
  if (!first) return null;
  const target = first.matches('[role="radiogroup"]') ? (first.querySelector<HTMLElement>("input:checked:not(:disabled)") ?? first.querySelector<HTMLElement>("input:not(:disabled)")) : first;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "center", behavior: "auto" });
  return target ?? null;
}
