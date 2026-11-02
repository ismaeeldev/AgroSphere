import { classifyVendorError } from "./classify";
import { NonRetryableAiError } from "./errors";

/** Counting semaphore for bounded concurrency. FIFO. */
export class Semaphore {
  private available: number;
  private waiters: (() => void)[] = [];

  constructor(readonly max: number) {
    if (!Number.isInteger(max) || max < 1) throw new RangeError("Semaphore max must be an integer >= 1");
    this.available = max;
  }

  async acquire(): Promise<() => void> {
    if (this.available > 0) this.available--;
    else await new Promise<void>((resolve) => this.waiters.push(resolve)); // slot handed over directly
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) next();
      else this.available++;
    };
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  get pending(): number {
    return this.waiters.length;
  }
}

/** p-limit style: `const limit = pLimit(3); await Promise.all(items.map(i => limit(() => work(i))))`. */
export function pLimit(concurrency: number): <T>(fn: () => Promise<T>) => Promise<T> {
  const sem = new Semaphore(concurrency);
  return (fn) => sem.run(fn);
}

/** Ordered concurrent map with bounded parallelism. Rejects with the first error. */
export function mapLimit<T, R>(items: readonly T[], concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const limit = pLimit(concurrency);
  return Promise.all(items.map((item, i) => limit(() => fn(item, i))));
}

/**
 * Splits items into batches whose estimated token sum stays <= maxTokens and size <= maxItems.
 * Order is preserved. An item that alone exceeds maxTokens is emitted as its own single-item batch
 * (the caller/vendor decides; pair with splitBatchOnTooLarge or clip upstream).
 */
export function batchByTokenBudget<T>(items: readonly T[], estimateTokens: (item: T) => number, maxTokens: number, maxItems: number): T[][] {
  if (maxItems < 1 || maxTokens < 1) throw new RangeError("maxItems and maxTokens must be >= 1");
  const batches: T[][] = [];
  let cur: T[] = [];
  let curTokens = 0;
  for (const item of items) {
    const t = Math.max(0, estimateTokens(item));
    if (cur.length > 0 && (cur.length >= maxItems || curTokens + t > maxTokens)) {
      batches.push(cur);
      cur = [];
      curTokens = 0;
    }
    cur.push(item);
    curTokens += t;
  }
  if (cur.length > 0) batches.push(cur);
  return batches;
}

/**
 * Runs `run(batch)`; on a content-too-long error halves the batch and runs each half (recursively),
 * concatenating results in input order. A single item that is still too long throws the error.
 * Other errors propagate untouched (let withRetry handle them inside `run`).
 */
export async function splitBatchOnTooLarge<T, R>(
  batch: readonly T[],
  run: (batch: readonly T[]) => Promise<R[]>,
  opts: { maxDepth?: number } = {},
  depth = 0,
): Promise<R[]> {
  try {
    return await run(batch);
  } catch (raw) {
    const err = classifyVendorError(raw);
    if (err.code !== "ai_content_too_large") throw err;
    if (batch.length <= 1 || depth >= (opts.maxDepth ?? 12)) {
      throw new NonRetryableAiError("Single item is too large to process", {
        code: "ai_content_too_large",
        httpStatus: 413,
        cause: err,
      });
    }
    const mid = Math.ceil(batch.length / 2);
    const left = await splitBatchOnTooLarge(batch.slice(0, mid), run, opts, depth + 1);
    const right = await splitBatchOnTooLarge(batch.slice(mid), run, opts, depth + 1);
    return [...left, ...right];
  }
}
