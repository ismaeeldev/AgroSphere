import { classifyVendorError } from "./classify";
import { AiError, NonRetryableAiError } from "./errors";

export interface RetryContext {
  attempt: number; // 1-based attempt that just failed
  delayMs: number;
  error: AiError;
}

export interface RetryOptions {
  /** Total attempts including the first. Default 3. */
  maxAttempts?: number;
  baseDelayMs?: number; // default 500
  maxDelayMs?: number; // backoff cap, default 10_000
  /** Longest Retry-After we will honour (default 60_000). Longer waits fail fast instead. */
  maxRetryAfterMs?: number;
  /** Budget for the whole operation including sleeps. */
  maxElapsedMs?: number;
  signal?: AbortSignal;
  vendor?: string;
  onRetry?: (ctx: RetryContext) => void;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

const aborted = () => new NonRetryableAiError("Aborted", { code: "ai_aborted", httpStatus: 499 });

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const onAbort = () => {
      clearTimeout(t);
      reject(aborted());
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Exponential backoff with full jitter: random() * min(max, base * 2^(attempt-1)). */
export function backoffDelayMs(attempt: number, base: number, max: number, random: () => number): number {
  return Math.floor(random() * Math.min(max, base * 2 ** (attempt - 1)));
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const base = opts.baseDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 10_000;
  const maxRetryAfter = opts.maxRetryAfterMs ?? 60_000;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const now = opts.now ?? Date.now;
  const start = now();

  for (let attempt = 1; ; attempt++) {
    if (opts.signal?.aborted) throw aborted();
    try {
      return await fn(attempt);
    } catch (raw) {
      const err = classifyVendorError(raw, { vendor: opts.vendor });
      // An open breaker is a fast-fail: immediate retries cannot help.
      if (!err.retryable || err.code === "ai_circuit_open" || attempt >= maxAttempts) throw err;

      let delay = backoffDelayMs(attempt, base, max, random);
      if (err.retryAfterMs !== undefined) {
        if (err.retryAfterMs > maxRetryAfter) throw err;
        delay = Math.max(delay, err.retryAfterMs);
      }
      if (opts.maxElapsedMs !== undefined && now() - start + delay > opts.maxElapsedMs) throw err;

      opts.onRetry?.({ attempt, delayMs: delay, error: err });
      await sleep(delay, opts.signal);
    }
  }
}
