"use client";

import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { AuthField } from "./AuthField";
import { StrengthMeter } from "./StrengthMeter";

export type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "placeholder"> & {
  label: string;
  error?: string | null;
  hint?: React.ReactNode;
  /** Show the strength meter (set / reset password screens). */
  strength?: { minLength: number };
  /** Controlled visibility (so a "confirm" field can follow the first one). Uncontrolled when omitted. */
  shown?: boolean;
  onShownChange?: (shown: boolean) => void;
  hideToggle?: boolean;
};

/** Password field: show/hide toggle (aria-pressed), caps-lock warning, optional strength meter. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { label, error, hint, strength, shown, onShownChange, hideToggle, value, onKeyDown, onKeyUp, onBlur, ...rest },
  ref
) {
  const [own, setOwn] = useState(false);
  const [caps, setCaps] = useState(false);
  const visible = shown ?? own;
  const toggle = () => {
    const next = !visible;
    if (shown === undefined) setOwn(next);
    onShownChange?.(next);
  };
  const sniff = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") === true);
  return (
    <AuthField
      ref={ref}
      label={label}
      error={error}
      hint={hint}
      type={visible ? "text" : "password"}
      value={value}
      spellCheck={false}
      autoCapitalize="none"
      onKeyDown={(e) => {
        sniff(e);
        onKeyDown?.(e);
      }}
      onKeyUp={(e) => {
        sniff(e);
        onKeyUp?.(e);
      }}
      onBlur={(e) => {
        setCaps(false);
        onBlur?.(e);
      }}
      end={
        hideToggle ? undefined : (
          <button type="button" onClick={toggle} aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} className="auth-iconbtn">
            {visible ? <EyeOff className="size-[1.1rem]" strokeWidth={1.6} aria-hidden="true" /> : <Eye className="size-[1.1rem]" strokeWidth={1.6} aria-hidden="true" />}
          </button>
        )
      }
      below={
        <>
          <div className="auth-slot" data-open={caps ? "true" : "false"} aria-live="polite">
            <div>
              {caps && (
                <p className="auth-caps">
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                  Caps Lock is on
                </p>
              )}
            </div>
          </div>
          {strength && typeof value === "string" && <StrengthMeter password={value} minLength={strength.minLength} />}
        </>
      }
      {...rest}
    />
  );
});
