import { classifyVendorError } from "./classify";
import { AiError, RetryableAiError } from "./errors";

export type BreakerState = "closed" | "open" | "half_open";

export interface BreakerOptions {
  /** Failure ratio (0-1) within the window that opens the breaker. Default 0.5. */
  failureRate?: number;
  /** Minimum calls in window before the rate is evaluated. Default 6. */
  minimumCalls?: number;
  windowMs?: number; // default 60_000
  coolDownMs?: number; // default 30_000
  now?: () => number;
}

/** Only health failures count; a 400/validation error proves the vendor is up. */
function countsAsFailure(err: AiError): boolean {
  return err.retryable && err.code !== "ai_circuit_open";
}

export class CircuitBreaker {
  private events: { t: number; ok: boolean }[] = [];
  private _state: BreakerState = "closed";
  private openedAt = 0;
  private probing = false;
  private readonly failureRate: number;
  private readonly minimumCalls: number;
  private readonly windowMs: number;
  private readonly coolDownMs: number;
  private readonly now: () => number;

  constructor(readonly vendor: string, opts: BreakerOptions = {}) {
    this.failureRate = opts.failureRate ?? 0.5;
    this.minimumCalls = opts.minimumCalls ?? 6;
    this.windowMs = opts.windowMs ?? 60_000;
    this.coolDownMs = opts.coolDownMs ?? 30_000;
    this.now = opts.now ?? Date.now;
  }

  get state(): BreakerState {
    if (this._state === "open" && this.now() - this.openedAt >= this.coolDownMs) this._state = "half_open";
    return this._state;
  }

  private open() {
    this._state = "open";
    this.openedAt = this.now();
    this.probing = false;
  }

  private openError(): RetryableAiError {
    const remaining = Math.max(0, this.coolDownMs - (this.now() - this.openedAt));
    return new RetryableAiError(`Circuit open for ${this.vendor}`, {
      code: "ai_circuit_open",
      httpStatus: 503,
      vendor: this.vendor,
      retryAfterMs: remaining,
    });
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const state = this.state;
    let isProbe = false;
    if (state === "open") throw this.openError();
    if (state === "half_open") {
      if (this.probing) throw this.openError(); // single probe at a time
      this.probing = true;
      isProbe = true;
    }
    try {
      const v = await fn();
      this.onResult(true, isProbe);
      return v;
    } catch (raw) {
      this.onResult(!countsAsFailure(classifyVendorError(raw, { vendor: this.vendor })), isProbe);
      throw raw;
    }
  }

  private onResult(ok: boolean, isProbe: boolean) {
    if (isProbe) {
      this.probing = false;
      if (ok) {
        this._state = "closed";
        this.events = [];
      } else this.open();
      return;
    }
    if (this._state !== "closed") return; // late result from a call started before the breaker opened
    const cutoff = this.now() - this.windowMs;
    this.events = this.events.filter((e) => e.t > cutoff);
    this.events.push({ t: this.now(), ok });
    const failures = this.events.filter((e) => !e.ok).length;
    if (this.events.length >= this.minimumCalls && failures / this.events.length >= this.failureRate) this.open();
  }

  reset() {
    this.events = [];
    this._state = "closed";
    this.probing = false;
  }
}

const registry = new Map<string, CircuitBreaker>();

/** One breaker per vendor per process. Options apply only on first creation. */
export function getBreaker(vendor: string, opts?: BreakerOptions): CircuitBreaker {
  let b = registry.get(vendor);
  if (!b) {
    b = new CircuitBreaker(vendor, opts);
    registry.set(vendor, b);
  }
  return b;
}

/** Throws a fast RetryableAiError (code ai_circuit_open) when the vendor's breaker is open. */
export function withBreaker<T>(vendor: string, fn: () => Promise<T>, opts?: BreakerOptions): Promise<T> {
  return getBreaker(vendor, opts).execute(fn);
}

export function resetBreakers(): void {
  registry.clear();
}
