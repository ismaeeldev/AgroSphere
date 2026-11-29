// Module 14.1 (R18) - pure helpers behind the login / TOTP lockout countdown (SRS 5.6 UX). Kept framework-free so the
// arithmetic is unit-testable; the React wrapper is components/shared/RateLimitNotice.tsx.

/** Largest wait we will ever display or honour (the 1 h backoff cap + slack). A hostile/garbled value cannot lock the UI forever. */
export const MAX_COUNTDOWN_SECONDS = 60 * 60 + 60;

/** Normalises a server `retryAfterSeconds` (number | numeric string | undefined) to a whole number of seconds, 0 when unusable. */
export function normalizeRetryAfter(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.ceil(n), MAX_COUNTDOWN_SECONDS);
}

/** Absolute deadline (epoch ms) for a wait of `retryAfterSeconds` starting at `now`. null when there is nothing to wait for. */
export function deadlineFrom(retryAfterSeconds: unknown, now: number): number | null {
  const s = normalizeRetryAfter(retryAfterSeconds);
  return s > 0 ? now + s * 1000 : null;
}

/** Whole seconds left until `deadline` (never negative). Based on a deadline, not a decrementing counter, so background-tab timer throttling cannot make it drift. */
export function remainingSeconds(deadline: number | null, now: number): number {
  if (deadline === null) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** "try again in 45 seconds" / "try again in 2 minutes" (same wording as lib/rate-limit/login-guard.ts so inline and server copy agree). */
export function formatWait(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s >= 60) {
    const mins = Math.ceil(s / 60);
    return `${mins} minute${mins === 1 ? "" : "s"}`;
  }
  return `${s} second${s === 1 ? "" : "s"}`;
}

/** Inline message shown under the password / code field while locked. Empty string when not locked. */
export function lockoutMessage(seconds: number): string {
  return seconds > 0 ? `Too many attempts. Try again in ${formatWait(seconds)}.` : "";
}
