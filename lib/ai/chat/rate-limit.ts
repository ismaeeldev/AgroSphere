import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";
import { RATE_LIMIT_KEY_PREFIX, SESSION_MAX_MESSAGES, SESSION_WINDOW_SECONDS } from "./constants";

// Per-session throttle (SRS 5.6a): key ratelimit:ai-chat:{userId | anonymousId} (two-branch rule, 7.4/11.2). The
// tenant-wide DAILY cap is NOT here: it is Module 11.4's checkAndReserveAiCostBudget (ratelimit:ai-cost:*, its own
// atomic Lua path). Module 14.1: shared limiter; a store outage degrades to a per-process counter.
export type { CounterStore };

export function chatRateLimitKey(identityValue: string): string {
  return `${RATE_LIMIT_KEY_PREFIX}${identityValue}`;
}

export async function checkChatThrottle(
  identityValue: string,
  store?: CounterStore,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const r = await limit({
    prefix: RATE_LIMIT_KEY_PREFIX.replace(/:$/, ""),
    key: identityValue,
    limit: SESSION_MAX_MESSAGES,
    windowSec: SESSION_WINDOW_SECONDS,
    onError: "memory",
    store,
    logTag: "ai-chat",
  });
  return { allowed: r.success, retryAfterSeconds: r.retryAfterSeconds };
}
