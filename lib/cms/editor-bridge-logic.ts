// Module 17 step 4: pure, DOM-free helpers shared by the canvas bridge and the editor-side host (and unit-testable without a browser):
// rect union / rounding / change detection, the rAF + min-interval batcher, the 3 s refresh throttle and the per-type flood guard.
// No imports: this file ends up in the edit-mode-only bridge chunk and in the editor shell, never in visitor bundles.

export type Rect = { top: number; left: number; width: number; height: number };

/** Union of rects, ignoring zero/negative-size and non-finite ones. Null when nothing measurable is left. */
export function unionRects(rects: readonly Rect[]): Rect | null {
  let top = Infinity, left = Infinity, bottom = -Infinity, right = -Infinity;
  for (const r of rects) {
    if (!(r.width > 0 && r.height > 0) || !Number.isFinite(r.top + r.left + r.width + r.height)) continue;
    top = Math.min(top, r.top);
    left = Math.min(left, r.left);
    bottom = Math.max(bottom, r.top + r.height);
    right = Math.max(right, r.left + r.width);
  }
  if (!Number.isFinite(top)) return null;
  return { top, left, width: right - left, height: bottom - top };
}

/**
 * Bug hunt 1 (B-02): the host rejects a `rects` message above 8 KB as too-large (MAX_RECTS_BYTES in editor-protocol.ts), and a rejected message hides
 * every overlay. A page with many blocks / long keys could cross that line, so the bridge trims the TAIL of the block list (then the locked list) until
 * the payload fits `budgetBytes`. Pure; payload keys are ASCII so string length equals byte length.
 */
export function fitRectsPayload<T extends { blocks: unknown[]; locked: unknown[]; items?: unknown[]; errors?: unknown[] }>(p: T, budgetBytes = 7600): T {
  let size = JSON.stringify(p).length;
  if (size <= budgetBytes) return p;
  // optional extras go first (list controls, then error outlines): selection / hover / drag only need blocks and locked regions
  if (p.items?.length || p.errors?.length) {
    const items = (p.items ?? []).slice();
    while (size > budgetBytes && items.length > 0) size -= JSON.stringify(items.pop()).length + 1;
    const errors = (p.errors ?? []).slice();
    while (size > budgetBytes && errors.length > 0) size -= JSON.stringify(errors.pop()).length + 1;
    p = { ...p, ...(p.items ? { items } : {}), ...(p.errors ? { errors } : {}) };
    if (size <= budgetBytes) return p;
  }
  const blocks = p.blocks.slice();
  const locked = p.locked.slice();
  while (size > budgetBytes && (blocks.length > 0 || locked.length > 0)) {
    const dropped = blocks.length > 0 ? blocks.pop() : locked.pop();
    size -= JSON.stringify(dropped).length + 1;
  }
  return { ...p, blocks, locked, ...(p.items ? { items: [] } : {}), ...(p.errors ? { errors: [] } : {}) };
}

/**
 * Bug hunt 1 (B-05): `scroll-to` (sent when the selection changes from the Outline or keyboard) used to ALWAYS jump the page so the block starts at the top,
 * even when it was already on screen, which made every Outline click scroll the preview. Scroll only when too little of the block is visible.
 */
export function needsScroll(top: number, height: number, scrollY: number, viewportH: number): boolean {
  if (!(viewportH > 0) || !(height > 0)) return true;
  const visible = Math.max(0, Math.min(top + height, scrollY + viewportH) - Math.max(top, scrollY));
  return visible < Math.min(height, viewportH) * 0.6;
}

export function roundRect(r: Rect): Rect {
  return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
}

/** Structural equality of two JSON-like payloads built by the bridge (stable key order). Used to skip an unchanged `rects` message. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.hasOwn(b as object, k) || !sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

export interface BatcherEnv {
  raf: (cb: () => void) => unknown;
  now: () => number;
  setTimer: (cb: () => void, ms: number) => unknown;
}

/**
 * Coalesces any number of schedule() calls into ONE run per animation frame, and never runs more often than every `minIntervalMs`
 * (a trailing run is guaranteed, so the last state is always reported). No polling: nothing runs unless schedule() was called.
 */
export function createBatcher(run: () => void, env: BatcherEnv, minIntervalMs: number): { schedule(): void; cancel(): void; readonly pending: boolean } {
  let pending = false;
  let last = -Infinity;
  let cancelled = false;
  const frame = () => {
    if (cancelled) return;
    const wait = last + minIntervalMs - env.now();
    if (wait > 0) {
      env.setTimer(() => env.raf(frame), wait);
      return;
    }
    pending = false;
    last = env.now();
    run();
  };
  return {
    schedule() {
      if (pending || cancelled) return;
      pending = true;
      env.raf(frame);
    },
    cancel() {
      cancelled = true;
      pending = false;
    },
    get pending() {
      return pending;
    },
  };
}

/** Client throttle for `refresh` (17.17 section 9.6: 1 per 3 s). `decide` returns 0 to run now, or the delay for ONE coalesced trailing run, or -1 if one is already queued. */
export class RefreshThrottle {
  private last = -Infinity;
  private queued = false;
  constructor(private readonly minMs = 3000) {}
  decide(now: number): number {
    if (this.queued) return -1;
    const wait = this.last + this.minMs - now;
    if (wait <= 0) {
      this.last = now;
      return 0;
    }
    this.queued = true;
    return wait;
  }
  /** Call when the queued trailing run actually fires. */
  fired(now: number): void {
    this.queued = false;
    this.last = now;
  }
}

export interface FloodLimit { max: number; windowMs: number }
/**
 * Fixed-window drop counters per message type (17.3: "drop and count, never queue unboundedly"). `allow` is O(1) and keeps no history.
 * `dropped` is what tests assert on (counters, not wall-clock timing).
 */
export class FloodGuard {
  readonly dropped: Record<string, number> = Object.create(null);
  private windows = new Map<string, { start: number; n: number }>();
  constructor(private readonly limits: Record<string, FloodLimit>, private readonly fallback: FloodLimit = { max: 60, windowMs: 1000 }) {}
  allow(type: string, now: number): boolean {
    const lim = Object.hasOwn(this.limits, type) ? this.limits[type] : this.fallback;
    let w = this.windows.get(type);
    if (!w || now - w.start >= lim.windowMs || now < w.start) {
      w = { start: now, n: 0 };
      this.windows.set(type, w);
    }
    if (w.n >= lim.max) {
      this.dropped[type] = (this.dropped[type] ?? 0) + 1;
      return false;
    }
    w.n++;
    return true;
  }
  get totalDropped(): number {
    return Object.values(this.dropped).reduce((a, b) => a + b, 0);
  }
}

/** Inbound limits on the canvas (messages from the editor). */
export const BRIDGE_INBOUND_LIMITS: Record<string, FloodLimit> = {
  init: { max: 5, windowMs: 1000 },
  "set-device": { max: 20, windowMs: 1000 },
  select: { max: 30, windowMs: 1000 },
  "scroll-to": { max: 10, windowMs: 1000 },
  highlight: { max: 30, windowMs: 1000 },
  refresh: { max: 5, windowMs: 1000 },
  "apply-theme": { max: 20, windowMs: 1000 },
  "apply-patch": { max: 70, windowMs: 1000 },
  "edit-begin": { max: 10, windowMs: 1000 },
};
/** Inbound limits in the editor (messages from the canvas): rects <= 10/s sent (12 tolerated), hover <= 1 per frame, text-edit <= 1 per frame per field (60/s). */
export const EDITOR_INBOUND_LIMITS: Record<string, FloodLimit> = {
  hello: { max: 3, windowMs: 1000 },
  ready: { max: 5, windowMs: 1000 },
  rects: { max: 12, windowMs: 1000 },
  hover: { max: 70, windowMs: 1000 },
  select: { max: 30, windowMs: 1000 },
  "text-edit": { max: 70, windowMs: 1000 },
  "edit-commit": { max: 30, windowMs: 1000 },
  "edit-start": { max: 30, windowMs: 1000 },
  "edit-cancel": { max: 30, windowMs: 1000 },
  "list-item-focus": { max: 30, windowMs: 1000 },
  "set-error-fields": { max: 10, windowMs: 1000 },
  "edit-markdown": { max: 20, windowMs: 1000 },
  "navigate-request": { max: 10, windowMs: 1000 },
  scroll: { max: 10, windowMs: 1000 },
  "measure-result": { max: 30, windowMs: 1000 },
  error: { max: 10, windowMs: 1000 },
};

// ---- canvas mutation guard (edit mode only) ---------------------------------------------------------------------------------------------------
// Browsers send Sec-Fetch-Dest: empty for fetch() inside an iframe, so the server cannot tell canvas requests from the editor's own. Inside the canvas every
// non-GET/HEAD/OPTIONS request therefore carries X-Editor-Canvas: 1 (proxy.ts turns it into a restrict-only block).
export const EDITOR_CANVAS_REQUEST_HEADER = "X-Editor-Canvas";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
export const isSafeMethod = (m: string | undefined | null): boolean => SAFE_METHODS.has((m || "GET").toUpperCase());

type FetchFn = (input: any, init?: any) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Returns a fetch that adds the header to unsafe requests only; init (other fields, Headers / array / record headers) is preserved. */
export function wrapFetch(orig: FetchFn): FetchFn {
  return function guardedFetch(input: any, init?: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
    const method: string | undefined = init?.method ?? (input && typeof input === "object" && typeof input.method === "string" ? input.method : undefined);
    if (isSafeMethod(method)) return orig(input, init);
    const base = init?.headers ?? (input && typeof input === "object" && input.headers ? input.headers : undefined);
    const headers = new Headers(base);
    headers.set(EDITOR_CANVAS_REQUEST_HEADER, "1");
    return orig(input, { ...(init ?? {}), headers });
  };
}

/** Patches window.fetch and XMLHttpRequest for one window; returns the undo function. */
export function installMutationGuard(win: { fetch?: FetchFn; XMLHttpRequest?: { prototype: any } }): () => void { // eslint-disable-line @typescript-eslint/no-explicit-any
  const undo: (() => void)[] = [];
  if (typeof win.fetch === "function") {
    const orig = win.fetch;
    win.fetch = wrapFetch(orig.bind(win));
    undo.push(() => { win.fetch = orig; });
  }
  const proto = win.XMLHttpRequest?.prototype;
  if (proto && typeof proto.open === "function" && typeof proto.send === "function") {
    const open = proto.open, send = proto.send;
    const methods = new WeakMap<object, string>();
    proto.open = function (this: object, method: string, ...rest: unknown[]) { methods.set(this, String(method)); return open.call(this, method, ...rest); };
    proto.send = function (this: { setRequestHeader(k: string, v: string): void }, ...args: unknown[]) {
      if (!isSafeMethod(methods.get(this))) { try { this.setRequestHeader(EDITOR_CANVAS_REQUEST_HEADER, "1"); } catch { /* not opened */ } }
      return send.apply(this, args);
    };
    undo.push(() => { proto.open = open; proto.send = send; });
  }
  return () => { for (const u of undo.reverse()) u(); };
}
