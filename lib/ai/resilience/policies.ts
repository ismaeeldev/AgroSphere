import { withBreaker, type BreakerOptions } from "./breaker";
import { withRetry, type RetryOptions } from "./retry";
import { withTimeout } from "./timeout";

export interface AiPolicy {
  /** Breaker key. Fallback chat on Anthropic uses its own breaker. */
  vendor: "openai" | "anthropic" | "kindwise" | "cloudinary";
  timeoutMs: number;
  /** Retries AFTER the first attempt. */
  retries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Cap on total elapsed time across attempts and sleeps. */
  maxElapsedMs: number;
  breaker: Required<Omit<BreakerOptions, "now">>;
}

const breaker = (minimumCalls: number, coolDownMs: number): AiPolicy["breaker"] => ({
  failureRate: 0.5,
  minimumCalls,
  windowMs: 60_000,
  coolDownMs,
});

/** Recommended defaults per call type (see README policy table). */
export const AI_POLICIES = {
  openaiEmbeddings: { vendor: "openai", timeoutMs: 20_000, retries: 4, baseDelayMs: 500, maxDelayMs: 8_000, maxElapsedMs: 90_000, breaker: breaker(6, 30_000) },
  // Timeout applies to the first token; once streaming, rely on the caller's idle/overall guard.
  chatCompletion: { vendor: "openai", timeoutMs: 15_000, retries: 2, baseDelayMs: 300, maxDelayMs: 2_000, maxElapsedMs: 25_000, breaker: breaker(6, 30_000) },
  chatFallbackAnthropic: { vendor: "anthropic", timeoutMs: 15_000, retries: 1, baseDelayMs: 300, maxDelayMs: 2_000, maxElapsedMs: 20_000, breaker: breaker(5, 30_000) },
  kindwise: { vendor: "kindwise", timeoutMs: 25_000, retries: 2, baseDelayMs: 1_000, maxDelayMs: 6_000, maxElapsedMs: 70_000, breaker: breaker(5, 45_000) },
  cloudinaryUpload: { vendor: "cloudinary", timeoutMs: 60_000, retries: 3, baseDelayMs: 1_000, maxDelayMs: 10_000, maxElapsedMs: 150_000, breaker: breaker(5, 30_000) },
  moderation: { vendor: "openai", timeoutMs: 8_000, retries: 1, baseDelayMs: 250, maxDelayMs: 1_000, maxElapsedMs: 12_000, breaker: breaker(8, 20_000) },
} as const satisfies Record<string, AiPolicy>;

export type AiPolicyName = keyof typeof AI_POLICIES;

export function retryOptionsFor(policy: AiPolicy, extra: Partial<RetryOptions> = {}): RetryOptions {
  return {
    maxAttempts: policy.retries + 1,
    baseDelayMs: policy.baseDelayMs,
    maxDelayMs: policy.maxDelayMs,
    maxElapsedMs: policy.maxElapsedMs,
    vendor: policy.vendor,
    ...extra,
  };
}

/**
 * Standard composition: breaker( retry( timeout( fn ) ) ). The breaker sees one outcome per logical call,
 * each attempt gets its own timeout and AbortSignal. `fn` MUST pass the signal to the vendor call.
 */
export function callWithPolicy<T>(
  policy: AiPolicy,
  fn: (signal: AbortSignal, attempt: number) => Promise<T>,
  extra: Partial<RetryOptions> & { breaker?: BreakerOptions } = {},
): Promise<T> {
  const { breaker: breakerOverride, ...retryExtra } = extra;
  return withBreaker(
    policy.vendor,
    () =>
      withRetry(
        (attempt) => withTimeout((signal) => fn(signal, attempt), policy.timeoutMs, { signal: retryExtra.signal, vendor: policy.vendor }),
        retryOptionsFor(policy, retryExtra),
      ),
    { ...policy.breaker, ...breakerOverride },
  );
}
