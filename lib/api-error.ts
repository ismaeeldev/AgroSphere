import { rateLimitMessage } from "@/lib/toasts";

export interface ApiError {
  error: string;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
  [key: string]: unknown;
}

const GENERIC_FALLBACK: ApiError = {
  error: "internal_error",
  message: "Something went wrong on our end — this has been reported.",
  retryable: false,
};

export function parseApiError(response: unknown): ApiError {
  if (
    typeof response === "object" &&
    response !== null &&
    "error" in response &&
    "message" in response &&
    "retryable" in response &&
    typeof (response as Record<string, unknown>).error === "string" &&
    typeof (response as Record<string, unknown>).message === "string" &&
    typeof (response as Record<string, unknown>).retryable === "boolean"
  ) {
    return response as ApiError;
  }
  return GENERIC_FALLBACK;
}

type ErrorDisplayBehavior = {
  displayAs: "inline-field" | "toast" | "redirect" | "retry-action";
};

const VALIDATION_ERROR_CODES = new Set(["validation_error", "invalid_input"]);
const AUTH_ERROR_CODES = new Set([
  "session_expired",
  "unauthorized",
  "wrong_tenant",
  "insufficient_permission",
]);

/**
 * Maps SRS 5.22a.2's error-class table to the correct UI behavior. This project's
 * error codes are endpoint-specific (stock_unavailable, plan_upgrade_required, ...),
 * so classification is driven by the shared fields every class sets consistently
 * (retryable, retryAfterSeconds) plus a small set of recognized auth/validation codes,
 * not by enumerating every possible `error` string.
 */
export function getErrorClassBehavior(apiError: ApiError): ErrorDisplayBehavior {
  if (apiError.error === "internal_error") {
    return { displayAs: "toast" };
  }
  if (AUTH_ERROR_CODES.has(apiError.error)) {
    return { displayAs: "redirect" };
  }
  if (VALIDATION_ERROR_CODES.has(apiError.error)) {
    return { displayAs: "inline-field" };
  }
  if (apiError.retryAfterSeconds !== undefined) {
    // Rate limit — toast states the wait (SRS 5.22a.2)
    return { displayAs: "toast" };
  }
  if (apiError.retryable) {
    // Vendor failure — user-triggered "try again", never a silent auto-retry
    return { displayAs: "retry-action" };
  }
  // State-conflict (stock_unavailable, plan_upgrade_required, etc.) — specific toast
  return { displayAs: "toast" };
}

/**
 * Toast copy for a caught fetch error. API errors (thrown as the plain ApiError object from
 * parseApiError) carry a specific server message, which is shown verbatim (ThemeGuideline 8.8).
 * A native Error — fetch's TypeError on a network failure ("Failed to fetch"), a JSON SyntaxError —
 * carries browser-internal text that means nothing to staff, so the caller's specific,
 * actionable fallback is shown instead.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return fallback;
  if (err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string") {
    return withRetryWait(err as { message: string; retryAfterSeconds?: unknown });
  }
  return fallback;
}

/**
 * A rate-limited response (retryAfterSeconds > 0) must tell the user how long to wait (SRS 5.22a.2). Server copy that already
 * states a wait ("... in 30 seconds") or has no wait to state is returned verbatim; otherwise the standard
 * "Too many attempts. Try again in N seconds." sentence is used so every 429 toast reads the same.
 */
export function withRetryWait(e: { message: string; retryAfterSeconds?: unknown }): string {
  const wait = e.retryAfterSeconds;
  if (typeof wait !== "number" || !Number.isFinite(wait) || wait <= 0) return e.message;
  if (/\d|second|minute|hour/i.test(e.message)) return e.message;
  return rateLimitMessage(e, e.message);
}
