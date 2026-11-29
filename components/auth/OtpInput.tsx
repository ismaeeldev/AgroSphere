"use client";

import "./auth.css";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { OTP_LENGTH, isOtpComplete, otpBackspace, otpDelete, otpInput, otpMoveFocus, sanitizeDigits, toCells } from "@/lib/auth-ui/otp";
import { useShake } from "./useShake";

export type OtpInputHandle = { focus: () => void; shake: () => void };

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Fired once per full code (typing the last digit, paste, or autofill). The parent submits and sets `pending`. */
  onComplete?: (code: string) => void;
  length?: number;
  disabled?: boolean;
  /** Request in flight: cells pulse and stay read-only. */
  pending?: boolean;
  /** Bump on every failed attempt to trigger the error shake. */
  errorTick?: number;
  invalid?: boolean;
  label: string;
  id?: string;
  autoFocus?: boolean;
  describedBy?: string;
};

/**
 * Segmented one-time-code entry. First cell carries autocomplete="one-time-code" (SMS / password-manager autofill drops the whole code in);
 * paste fills forward from any cell; Backspace steps back; arrows/Home/End move; completing the code auto-submits once.
 * Pure editing rules live in lib/auth-ui/otp.ts (unit-tested without a DOM).
 */
export const OtpInput = forwardRef<OtpInputHandle, Props>(function OtpInput(
  { value, onChange, onComplete, length = OTP_LENGTH, disabled, pending, errorTick = 0, invalid, label, id = "otp", autoFocus, describedBy },
  handle
) {
  const cells = useRef<(HTMLInputElement | null)[]>([]);
  const firedFor = useRef<string | null>(null);
  const { ref: groupRef, shake } = useShake<HTMLDivElement>();
  const digits = toCells(value, length);
  const locked = disabled || pending;

  useImperativeHandle(handle, () => ({ focus: () => cells.current[Math.min(sanitizeDigits(value, length).length, length - 1)]?.focus(), shake }), [value, length, shake]);

  useEffect(() => {
    if (errorTick > 0) shake();
  }, [errorTick, shake]);

  // Re-arm auto-submit once the code is no longer complete (the user edits after a failed attempt).
  useEffect(() => {
    if (!isOtpComplete(value, length)) firedFor.current = null;
  }, [value, length]);

  function commit(next: string, focus: number) {
    onChange(next);
    // Synchronous: all cells are already mounted, and a deferred focus lets a fast typist (or a test driver) write the next digit into the old cell.
    cells.current[focus]?.focus();
    if (isOtpComplete(next, length) && firedFor.current !== next) {
      firedFor.current = next;
      onComplete?.(next);
    }
  }

  return (
    <div ref={groupRef} role="group" aria-label={label} aria-describedby={describedBy} className="auth-otp" data-error={invalid ? "true" : "false"} data-pending={pending ? "true" : "false"}>
      {digits.map((d, i) => (
        <span key={i} className="contents">
          {i === length / 2 && length % 2 === 0 && <span className="auth-otp__sep" aria-hidden="true" />}
          <input
            ref={(el) => {
              cells.current[i] = el;
            }}
            id={i === 0 ? id : `${id}-${i}`}
            style={{ "--i": i } as React.CSSProperties}
            className="auth-otp__cell"
            data-filled={d ? "true" : "false"}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            autoCapitalize="none"
            spellCheck={false}
            aria-label={`${label}, digit ${i + 1} of ${length}`}
            aria-invalid={invalid ? true : undefined}
            autoFocus={autoFocus && i === 0}
            disabled={disabled}
            readOnly={pending}
            value={d}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              if (locked) return;
              const r = otpInput(value, i, e.target.value, length);
              commit(r.value, r.focus);
            }}
            onPaste={(e) => {
              if (locked) return;
              e.preventDefault();
              const r = otpInput(value, i, e.clipboardData.getData("text"), length);
              commit(r.value, r.focus);
            }}
            onKeyDown={(e) => {
              if (locked) return;
              if (e.key === "Backspace") {
                e.preventDefault();
                const r = otpBackspace(value, i, length);
                onChange(r.value);
                cells.current[r.focus]?.focus();
              } else if (e.key === "Delete") {
                e.preventDefault();
                onChange(otpDelete(value, i, length).value);
              } else {
                const to = otpMoveFocus(i, e.key, length);
                if (to !== null) {
                  e.preventDefault();
                  cells.current[to]?.focus();
                }
              }
            }}
          />
        </span>
      ))}
    </div>
  );
});
