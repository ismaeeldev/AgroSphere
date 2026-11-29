import { createHash } from "crypto";
import { getRedisStore, processMemoryStore, type CounterStore } from "./store";

// Module 14.1 - the single fixed-window primitive (INCR + EXPIRE on first hit) every route-level limit
// delegates to. It reproduces, call for call, what each pre-14.1 inline limiter did: same key, same window,
// same limit; only the plumbing is shared. `onError` captures the per-limiter outage decision that already
// existed (and is recorded in docs/REDIS-KEY-NAMESPACE.md):
//   "throw"  - propagate the store error (caller decides)         "closed" - deny
//   "open"   - allow (log)                                          "memory" - per-process counter
export type OnError = "throw" | "closed" | "open" | "memory";

export interface LimitInput {
  /** Full prefix WITHOUT trailing colon, e.g. "ratelimit:contact". Must be listed in docs/REDIS-KEY-NAMESPACE.md. */
  prefix: string;
  key: string;
  limit: number;
  windowSec: number;
  onError?: OnError;
  store?: CounterStore;
  /** Log tag used on a store failure (keeps each limiter's existing tag). */
  logTag?: string;
}

export interface LimitResult {
  success: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
}

// Audit B-005: callers key limiters on raw user input (an email, an account id). An oversized value (a 300 KB `email` on
// /api/get-started/resend-draft-link) became a 300 KB Redis key, the store call failed and the throw-on-error limiter turned it into a 500.
// Any key above this length is replaced by a fixed-size digest, so no caller can be made to build an unbounded key. Short keys are untouched.
export const MAX_KEY_LENGTH = 200;

export function fullKey(prefix: string, key: string): string {
  const k = key.length > MAX_KEY_LENGTH ? `${key.slice(0, 32)}~${createHash("sha256").update(key).digest("hex")}` : key;
  return `${prefix}:${k}`;
}

const legacyMemory = new Map<string, { count: number; resetAt: number }>();

/** Synchronous per-process fixed window (diagnosis/wishlist keep this exact contract). */
export function memoryHit(key: string, max: number, windowSeconds: number, now = Date.now()) {
  let entry = legacyMemory.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowSeconds * 1000 };
    legacyMemory.set(key, entry);
  }
  entry.count += 1;
  const allowed = entry.count <= max;
  return { allowed, retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}
export function resetMemory(): void {
  legacyMemory.clear();
}

async function hitStore(s: CounterStore, key: string, max: number, windowSec: number): Promise<LimitResult> {
  const count = await s.incr(key);
  if (count === 1) await s.expire(key, windowSec);
  if (count <= max) return { success: true, count, remaining: max - count, retryAfterSeconds: 0 };
  let ttl = s.ttl ? await s.ttl(key) : windowSec;
  if (ttl < 0) {
    // No expiry on the key (an earlier EXPIRE failed): repair so the caller is never blocked forever.
    await s.expire(key, windowSec);
    ttl = windowSec;
  }
  return { success: false, count, remaining: 0, retryAfterSeconds: ttl > 0 ? ttl : windowSec };
}

export async function limit(i: LimitInput): Promise<LimitResult> {
  const key = fullKey(i.prefix, i.key);
  const onError = i.onError ?? "throw";
  try {
    return await hitStore(i.store ?? getRedisStore(), key, i.limit, i.windowSec);
  } catch (err) {
    if (onError === "throw") throw err;
    console.error(`[${i.logTag ?? i.prefix}] rate-limit store failed (${onError})`, err);
    if (onError === "open") return { success: true, count: 0, remaining: i.limit, retryAfterSeconds: 0 };
    if (onError === "closed") return { success: false, count: 0, remaining: 0, retryAfterSeconds: i.windowSec };
    return hitStore(processMemoryStore, key, i.limit, i.windowSec);
  }
}
