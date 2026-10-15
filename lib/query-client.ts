import { QueryClient } from "@tanstack/react-query";
import { parseApiError } from "@/lib/api-error";

function getRetryDelay(failureCount: number, error: unknown): number {
  const apiError = parseApiError(error);
  if (apiError.retryAfterSeconds !== undefined) {
    return apiError.retryAfterSeconds * 1000;
  }
  // TanStack Query's default exponential backoff curve: 1s, 2s, 4s, ... capped at 30s
  return Math.min(1000 * 2 ** failureCount, 30000);
}

function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  // retryable is already correctly set per SRS 5.22a.2's error-class table at the
  // API layer — 4xx validation/conflict/auth errors are retryable: false, 5xx/network
  // failures and 429 (rate limit) are retryable: true. No separate status-code check
  // needed here; this single field is the source of truth.
  const apiError = parseApiError(error);
  if (!apiError.retryable) return false;
  return failureCount < 3;
}

// Mutations are always user-initiated submits in this project (no background
// mutations exist yet) — SRS 5.22a.2 explicitly forbids silently auto-retrying a
// user-initiated submit for BOTH the rate-limit row ("never auto-retries a
// user-initiated submit without their action") and the vendor-failure row ("not an
// automatic silent retry — the user stays in control"). TanStack Query's retry
// option must never fire for mutations; the retry affordance is a UI "Try again"
// button the caller wires up itself, reusing the same retryable/retryAfterSeconds
// fields this file already parses.
function shouldRetryMutation(): boolean {
  return false;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      networkMode: "online",
      retry: shouldRetryQuery,
      retryDelay: getRetryDelay,
    },
    mutations: {
      networkMode: "online",
      retry: shouldRetryMutation,
    },
  },
});
