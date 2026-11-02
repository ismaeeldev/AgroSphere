import { NonRetryableAiError, TimeoutAiError } from "./errors";

export interface TimeoutOptions {
  signal?: AbortSignal;
  /** Label used in the (internal) error message only. */
  label?: string;
  vendor?: string;
}

/**
 * Runs fn with a deadline. fn receives an AbortSignal that fires on timeout OR when the parent signal
 * aborts, so vendor SDK calls (`{ signal }`) are actually cancelled. Timer and listener are always cleaned up.
 */
export function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, opts: TimeoutOptions = {}): Promise<T> {
  const parent = opts.signal;
  const abortedErr = () =>
    new NonRetryableAiError("Operation aborted by caller", { code: "ai_aborted", httpStatus: 499, vendor: opts.vendor });
  if (parent?.aborted) return Promise.reject(abortedErr());

  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onParentAbort = () =>
      finish(() => {
        const e = abortedErr();
        controller.abort(e);
        reject(e);
      });
    function finish(done: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      parent?.removeEventListener("abort", onParentAbort);
      done();
    }
    const timer = setTimeout(() => {
      const timeoutErr = new TimeoutAiError(`${opts.label ?? "Operation"} timed out after ${ms}ms`, { vendor: opts.vendor });
      finish(() => {
        controller.abort(timeoutErr);
        reject(timeoutErr);
      });
    }, ms);
    parent?.addEventListener("abort", onParentAbort, { once: true });

    let p: Promise<T>;
    try {
      p = Promise.resolve(fn(controller.signal));
    } catch (e) {
      finish(() => reject(e));
      return;
    }
    p.then(
      (v) => finish(() => resolve(v)),
      (e) => finish(() => reject(e)),
    );
  });
}
