"use client";

import "./auth.css";
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "placeholder"> & {
  label: string;
  /** Inline error (from mapApiErrorToFields). Rendered in an always-mounted polite live region under the field. */
  error?: string | null;
  hint?: ReactNode;
  /** Trailing control (show/hide button). Reserves right padding. */
  end?: ReactNode;
  /** Extra content under the field and before the error (caps-lock warning, strength meter). */
  below?: ReactNode;
  wrapperClassName?: string;
};

/** Floating-label input. 56px tall (44px+ target), label animates with transform only, error text expands without a layout jump. */
export const AuthField = forwardRef<HTMLInputElement, AuthFieldProps>(function AuthField(
  { label, error, hint, end, below, id, className, wrapperClassName, "aria-describedby": describedBy, ...rest },
  ref
) {
  const auto = useId();
  const fid = id ?? `af-${auto}`;
  const errId = `${fid}-err`;
  const hintId = `${fid}-hint`;
  const describe = [describedBy, error ? errId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={wrapperClassName}>
      <div className={cn("auth-field", end ? "auth-field--end" : null)}>
        <input ref={ref} id={fid} placeholder=" " aria-invalid={error ? true : undefined} aria-describedby={describe} className={cn("auth-field__input", className)} {...rest} />
        <label htmlFor={fid} className="auth-field__label">
          {label}
        </label>
        {end && <div className="auth-field__end">{end}</div>}
      </div>
      {below}
      {hint && !error && (
        <p id={hintId} className="auth-hint">
          {hint}
        </p>
      )}
      <div className="auth-slot" data-open={error ? "true" : "false"} aria-live="polite">
        <div>
          {error && (
            <p id={errId} className="auth-fielderr">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
});
