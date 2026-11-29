"use client";

import { useCallback, useEffect, useState } from "react";
import { deadlineFrom, lockoutMessage, remainingSeconds } from "@/lib/retry-countdown";

// Module 14.1 - shared 429 UX: inline countdown + disabled submit that re-enables by itself.
// `retrySecondsFrom` reads the standard top-level `retryAfterSeconds` (falls back to the Retry-After header).
export function retrySecondsFrom(body: unknown, header?: string | null): number {
  const fromBody = (body as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds;
  const raw = typeof fromBody === "number" ? fromBody : header ? Number(header) : NaN;
  return Number.isFinite(raw) && raw > 0 ? Math.min(Math.ceil(raw), 3600) : 60;
}

/**
 * The single lockout hook (merged from the former hooks/shared copy). State derives from an absolute deadline, so
 * throttled background timers cannot make it drift. `secondsLeft` and `remaining` are the same value.
 */
export function useRetryCountdown() {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (deadline === null) return;
    const tick = () => {
      const left = remainingSeconds(deadline, Date.now());
      setRemaining(left);
      if (left <= 0) setDeadline(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deadline]);
  const start = useCallback((retryAfterSeconds: unknown) => {
    const now = Date.now();
    const next = deadlineFrom(retryAfterSeconds, now);
    setDeadline(next);
    setRemaining(remainingSeconds(next, now));
  }, []);
  const clear = useCallback(() => {
    setDeadline(null);
    setRemaining(0);
  }, []);
  return { secondsLeft: remaining, remaining, locked: remaining > 0, message: lockoutMessage(remaining), start, clear };
}

export function formatWait(s: number): string {
  return s >= 120 ? `${Math.ceil(s / 60)} minutes` : `${s} second${s === 1 ? "" : "s"}`;
}

/** Always mounted so assistive tech announces it; the screen-reader text is static (set once), the visible countdown is aria-hidden. */
export function RateLimitNotice({ secondsLeft, announce }: { secondsLeft: number; announce: string }) {
  return (
    <div role="status" aria-live="polite" className={secondsLeft > 0 ? "rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" : "sr-only"}>
      {secondsLeft > 0 && (
        <>
          <span className="sr-only">{announce}</span>
          <span aria-hidden="true">Too many attempts. Try again in {formatWait(secondsLeft)}.</span>
        </>
      )}
    </div>
  );
}
