// Round-trip tracer for the Neon pool (DEBUG_DB_TRACE=1). NEVER active in production: the flag is evaluated once at module load and
// requires NODE_ENV !== "production"; when it is off, `recordRoundTrip` is a constant no-op and nothing wraps the pool for tracing.
export const DB_TRACE_ENABLED = process.env.DEBUG_DB_TRACE === "1" && process.env.NODE_ENV !== "production";

export interface TraceEvent {
  at: number; // ms since scope start
  ms: number; // duration of this round trip
  kind: "query" | "connect";
  sql: string; // first 90 chars, parameters never recorded
}
export interface TraceScope {
  label: string;
  startedAt: number;
  roundTrips: number;
  connects: number;
  events: TraceEvent[];
}

// Module-level current scope (no node:async_hooks import: this file is reachable from bundles Turbopack builds for non-Node targets).
// Diagnostic use is sequential, so one active scope at a time is sufficient.
let current: TraceScope | null = null;
const globalScope: TraceScope = { label: "global", startedAt: Date.now(), roundTrips: 0, connects: 0, events: [] };

export function recordRoundTrip(kind: TraceEvent["kind"], sql: string, startedAtMs: number): void {
  if (!DB_TRACE_ENABLED) return;
  const now = Date.now();
  const s = current ?? globalScope;
  if (kind === "query") s.roundTrips += 1;
  else s.connects += 1;
  s.events.push({ at: startedAtMs - s.startedAt, ms: now - startedAtMs, kind, sql: sql.replace(/\s+/g, " ").slice(0, 90) });
}

/** Run `fn` inside a named trace scope and return its result plus the round-trip tally. Test/diagnostic use only. */
export async function withTrace<T>(label: string, fn: () => Promise<T>): Promise<{ result: T; scope: TraceScope; wallMs: number }> {
  const scope: TraceScope = { label, startedAt: Date.now(), roundTrips: 0, connects: 0, events: [] };
  const t0 = Date.now();
  current = scope;
  let result: T;
  try {
    result = await fn();
  } finally {
    current = null;
  }
  return { result, scope, wallMs: Date.now() - t0 };
}
