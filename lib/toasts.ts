// Established pattern for every future module's mutation-driven toasts (SRS 5.24,
// ThemeGuideline.md Section 8.8): one named export per mutating action, each
// returning the { loading, success, error } message set toast.promise() needs.
// Add new entries here incrementally as each module introduces that action — do
// not invent entries for actions that don't exist yet.

import type { ApiError } from "@/lib/api-error";

export const cartToasts = {
  add: {
    loading: "Adding to your Protection Plan...",
    success: (name: string) => `${name} added to your Protection Plan`,
    error: (err: ApiError) => err.message,
  },
  increaseQuantity: {
    success: (name: string) => `${name} quantity increased`,
  },
  remove: {
    success: (name: string) => `${name} removed from Plan`,
  },
  clear: {
    success: "Protection Plan cleared",
  },
} as const;

// Per-type toast durations (ThemeGuideline.md Section 8.8) — pass explicitly on
// each toast.x() call, since Sonner's toastOptions.duration is a single global
// default, not per-type.
export const TOAST_DURATION = {
  success: 4000,
  error: 6000,
  info: 4000,
} as const;

// Module 14.1/14.2 (SRS 5.22a.2): a 429 toast states the wait. Builds "Try again in N seconds" from
// the standard top-level `retryAfterSeconds` (falls back to the `Retry-After` header value, then to
// the caller's copy). Pure so the mapping is unit-testable.
export function rateLimitMessage(
  body: unknown,
  fallback: string,
  retryAfterHeader?: string | null
): string {
  const fromBody = (body as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds;
  const header = retryAfterHeader ? Number(retryAfterHeader) : NaN;
  const raw = typeof fromBody === "number" ? fromBody : header;
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  const s = Math.ceil(raw);
  if (s >= 120) return `Too many attempts. Try again in ${Math.ceil(s / 60)} minutes.`;
  return `Too many attempts. Try again in ${s} second${s === 1 ? "" : "s"}.`;
}

/** Destructive-ish action with a recovery path: "Item archived" + Undo. The toast stays 8s (longer than a plain toast) so Undo is reachable. */
export const UNDO_TOAST_DURATION = 8000;
export function undoToastOptions(onUndo: () => void) {
  return { duration: UNDO_TOAST_DURATION, action: { label: "Undo", onClick: onUndo } } as const;
}
