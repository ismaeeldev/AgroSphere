"use client";

import "./auth.css";
import { Check, Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  children: ReactNode;
  pending?: boolean;
  pendingLabel?: string;
  /** Seconds of lockout left (useRetryCountdown().secondsLeft). > 0 disables the button and shows the live countdown. */
  lockedSeconds?: number;
  done?: boolean;
  doneLabel?: string;
  /** Trailing arrow that nudges on hover. */
  arrow?: boolean;
  variant?: "solid" | "ghost";
};

/** Primary action: press feedback, hover sheen, pending spinner, lockout countdown ("Try again in 42s") and a success state. */
export const CountdownButton = forwardRef<HTMLButtonElement, Props>(function CountdownButton(
  { children, pending, pendingLabel = "Working…", lockedSeconds = 0, done, doneLabel = "Done", arrow, variant = "solid", className, disabled, type = "submit", ...rest },
  ref
) {
  const locked = lockedSeconds > 0;
  const state = done ? "done" : locked ? "locked" : pending ? "pending" : "idle";
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || pending || locked || done}
      aria-busy={pending || undefined}
      data-state={state}
      className={cn("auth-btn", variant === "ghost" && "auth-btn--ghost", className)}
      {...rest}
    >
      {done ? (
        <>
          <Check className="size-4" strokeWidth={2.4} aria-hidden="true" />
          {doneLabel}
        </>
      ) : locked ? (
        <span className="tabular-nums">Try again in {lockedSeconds}s</span>
      ) : pending ? (
        <>
          <Loader2 className="au-spinner size-4" aria-hidden="true" />
          {pendingLabel}
        </>
      ) : (
        <>
          {children}
          {arrow && (
            <span aria-hidden="true" className="au-arrow">
              →
            </span>
          )}
        </>
      )}
    </button>
  );
});
