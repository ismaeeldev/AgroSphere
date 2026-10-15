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
  success: 3000,
  error: 5000,
  info: 4000,
} as const;
