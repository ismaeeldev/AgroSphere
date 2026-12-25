// Module 17.9 autosave queue (17.16 item 9 status text). Pure scheduling: no React, no DOM, no fetch. The caller supplies `send()` (which builds the
// body from the CURRENT document, so a flush always carries the latest edits) and an environment with a clock + timers (tests drive it with a fake).
// Rules: debounce 800 ms after the last change; at most 5 s from the first unsaved change while typing; at least 2 s between flushes; at most 30
// flushes in any 60 s; ONE request in flight; failures retry with backoff 1 s, 2 s, 4 s ... 30 s; 429 waits for Retry-After; 409 / 401 / 403 stop
// the queue (the user decides); a 400 stops retrying until the next edit (the same body would fail again).

export type SendResult =
  | { kind: "ok" }
  | { kind: "nothing" }
  | { kind: "stale" }
  | { kind: "rate"; retryAfterMs: number }
  | { kind: "auth" }
  | { kind: "invalid" }
  | { kind: "retry" };

export type QueueStatus = "saved" | "saving" | "error" | "conflict";

export interface QueueEnv {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (h: unknown) => void;
}

export const QUEUE_LIMITS = { debounceMs: 800, maxWaitMs: 5000, minGapMs: 2000, maxPerMinute: 30, backoffStartMs: 1000, backoffMaxMs: 30_000 } as const;

export const realEnv: QueueEnv = { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export class SaveQueue {
  private timer: unknown = null;
  private firstDirty: number | null = null;
  private lastChange = 0;
  private gen = 0;
  private lastStart = -Infinity;
  private starts: number[] = [];
  private inFlight = false;
  private blockedUntil = 0;
  private failures = 0;
  private halted: "none" | "conflict" | "auth" | "invalid" = "none";
  private online = true;
  private disposed = false;
  private waiters: ((saved: boolean) => void)[] = [];

  constructor(private readonly opts: { send: () => Promise<SendResult>; onStatus: (s: QueueStatus) => void; env?: QueueEnv }) {}

  private get env(): QueueEnv {
    return this.opts.env ?? realEnv;
  }

  /** The document changed. */
  touch(): void {
    if (this.disposed) return;
    const now = this.env.now();
    this.lastChange = now;
    this.gen++;
    if (this.firstDirty === null) this.firstDirty = now;
    if (this.halted === "invalid") this.halted = "none"; // a new edit may fix what the server refused
    this.plan();
  }

  setOnline(v: boolean): void {
    this.online = v;
    if (v && this.firstDirty !== null) this.plan();
  }

  /** The user resolved a conflict (kept their changes after a reload of tokens): resume. */
  resume(): void {
    this.halted = "none";
    this.failures = 0;
    if (this.firstDirty !== null) this.plan();
  }

  get pending(): boolean {
    return this.firstDirty !== null || this.inFlight;
  }

  /** Flush as soon as the rules allow (Publish needs the server to hold everything). Resolves true when nothing is pending afterwards. */
  flushSoon(): Promise<boolean> {
    if (this.firstDirty === null && !this.inFlight) return Promise.resolve(this.halted === "none");
    return new Promise((resolve) => {
      this.waiters.push(resolve);
      if (this.firstDirty !== null) this.plan(true);
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.env.clearTimer(this.timer);
    this.timer = null;
    this.settle(false);
  }

  private settle(ok: boolean): void {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f(ok);
  }

  private rateGate(now: number): number {
    this.starts = this.starts.filter((t) => now - t < 60_000);
    return this.starts.length >= QUEUE_LIMITS.maxPerMinute ? this.starts[0] + 60_000 : 0;
  }

  private plan(eager = false): void {
    if (this.disposed || this.inFlight || this.halted !== "none" || this.firstDirty === null) return;
    const now = this.env.now();
    const wanted = eager ? now : Math.min(this.lastChange + QUEUE_LIMITS.debounceMs, this.firstDirty + QUEUE_LIMITS.maxWaitMs);
    const at = Math.max(wanted, this.lastStart + QUEUE_LIMITS.minGapMs, this.blockedUntil, this.rateGate(now));
    if (this.timer !== null) this.env.clearTimer(this.timer);
    this.timer = this.env.setTimer(() => void this.fire(), Math.max(0, at - now));
  }

  private async fire(): Promise<void> {
    this.timer = null;
    if (this.disposed || this.inFlight || this.firstDirty === null || this.halted !== "none") return;
    if (!this.online) return; // setOnline(true) plans again
    const startedAt = this.env.now();
    const startGen = this.gen;
    this.inFlight = true;
    this.lastStart = startedAt;
    this.starts.push(startedAt);
    this.opts.onStatus("saving");
    let res: SendResult;
    try {
      res = await this.opts.send();
    } catch {
      res = { kind: "retry" };
    }
    this.inFlight = false;
    if (this.disposed) return;
    const touchedMeanwhile = this.gen !== startGen;
    switch (res.kind) {
      case "ok":
      case "nothing":
        this.failures = 0;
        this.firstDirty = touchedMeanwhile ? this.lastChange : null;
        break;
      case "rate":
        this.blockedUntil = this.env.now() + Math.max(1000, res.retryAfterMs);
        this.opts.onStatus("error");
        break;
      case "retry": {
        this.failures++;
        const wait = Math.min(QUEUE_LIMITS.backoffMaxMs, QUEUE_LIMITS.backoffStartMs * 2 ** (this.failures - 1));
        this.blockedUntil = this.env.now() + wait;
        this.opts.onStatus("error");
        break;
      }
      case "stale":
        this.halted = "conflict";
        this.opts.onStatus("conflict");
        this.settle(false);
        return;
      case "auth":
        this.halted = "auth";
        this.opts.onStatus("error");
        this.settle(false);
        return;
      case "invalid":
        this.halted = "invalid";
        this.opts.onStatus("error");
        this.settle(false);
        return;
    }
    if (res.kind === "ok" || res.kind === "nothing") {
      if (this.firstDirty === null) {
        this.opts.onStatus("saved");
        this.settle(true);
        return;
      }
      this.opts.onStatus("saving");
    }
    this.plan(this.waiters.length > 0);
  }
}
