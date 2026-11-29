// Short in-process cache for the marketing site's read-mostly database reads (page copy, legal documents, plan limits).
// The nonce CSP makes every route dynamic, and each uncached read costs several round trips to the remote database, which put
// 2-4 s of server time in front of LCP. Stale-while-revalidate: a value is fresh for FRESH_MS; after that it is still served
// (up to STALE_MS) while one background read refreshes it, so visitors rarely wait on a cold read. Only successful reads are
// stored, concurrent callers share one in-flight read, and publishing a legal document clears everything immediately.
const FRESH_MS = 30_000;
const STALE_MS = 10 * 60_000;
// F-005: prices and legal text are MONEY/LAW content: they may be served stale for one minute at most (per server instance), not ten. Copy-only sections keep the long window.
const STRICT_STALE_MS = 60_000;
export function staleWindowMs(key: string): number {
  return key.startsWith("pricing:") || key.startsWith("legal:") ? STRICT_STALE_MS : STALE_MS;
}
const MAX_ENTRIES = 100;

// F-005: cross-instance invalidation. Publishing a price or legal document bumps a shared epoch counter (Redis); every instance
// compares it (re-read at most every EPOCH_CHECK_MS) before serving a pricing:/legal: value and drops entries cached under an
// older epoch. Without Redis (or if it errors) the 60 s strict stale window above is the fallback.
const EPOCH_CHECK_MS = 2_000;
export interface EpochStore { get(): Promise<number>; bump(): Promise<number> }
let epochStore: EpochStore | null | undefined;
let knownEpoch = 0;
let epochCheckedAt = 0;
async function resolveEpochStore(): Promise<EpochStore | null> {
  if (epochStore !== undefined) return epochStore;
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return (epochStore = null);
  const { Redis } = await import("@upstash/redis");
  const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
  return (epochStore = { get: async () => Number((await r.get("marketing:epoch")) ?? 0), bump: async () => await r.incr("marketing:epoch") });
}
/** Test hook: swap the shared epoch store (pass undefined to restore env-based resolution). */
export function __setEpochStoreForTest(s: EpochStore | null | undefined): void { epochStore = s; knownEpoch = 0; epochCheckedAt = 0; }
async function epochMoved(): Promise<boolean> {
  const now = Date.now();
  if (now - epochCheckedAt < EPOCH_CHECK_MS) return false;
  epochCheckedAt = now;
  try {
    const s = await resolveEpochStore();
    if (!s) return false;
    const e = await s.get();
    if (e !== knownEpoch) { knownEpoch = e; return true; }
  } catch { /* Redis down: fall back to the stale window */ }
  return false;
}
/** Call after publishing a price or legal document: clears this instance and tells every other instance to drop pricing:/legal: values. */
export async function publishMarketingChange(): Promise<void> {
  clearMarketingCache();
  try {
    const s = await resolveEpochStore();
    if (s) { knownEpoch = await s.bump(); epochCheckedAt = Date.now(); }
  } catch (e) { console.error("[marketing-cache] epoch bump failed (other instances fall back to the 60 s window):", e); }
}

const store = new Map<string, { fresh: number; stale: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

function load<T>(key: string, read: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = read()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
      const now = Date.now();
      store.set(key, { fresh: now + FRESH_MS, stale: now + staleWindowMs(key), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function cachedRead<T>(key: string, read: () => Promise<T>): Promise<T> {
  if (staleWindowMs(key) === STRICT_STALE_MS && (await epochMoved())) {
    for (const k of [...store.keys()]) if (staleWindowMs(k) === STRICT_STALE_MS) store.delete(k);
  }
  const hit = store.get(key);
  const now = Date.now();
  if (hit && hit.fresh > now) return hit.value as T;
  if (hit && hit.stale > now) {
    void load(key, read).catch(() => {}); // refresh in the background; keep serving the previous value
    return hit.value as T;
  }
  return load(key, read);
}

export function clearMarketingCache(): void {
  store.clear();
}
