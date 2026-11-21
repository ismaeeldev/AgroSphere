// Short in-process cache for the marketing site's read-mostly database reads (page copy, legal documents, plan limits).
// The nonce CSP makes every route dynamic, and each uncached read costs several round trips to the remote database, which put
// 2-4 s of server time in front of LCP. Stale-while-revalidate: a value is fresh for FRESH_MS; after that it is still served
// (up to STALE_MS) while one background read refreshes it, so visitors rarely wait on a cold read. Only successful reads are
// stored, concurrent callers share one in-flight read, and publishing a legal document clears everything immediately.
const FRESH_MS = 30_000;
const STALE_MS = 10 * 60_000;
const MAX_ENTRIES = 100;

const store = new Map<string, { fresh: number; stale: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

function load<T>(key: string, read: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const p = read()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
      const now = Date.now();
      store.set(key, { fresh: now + FRESH_MS, stale: now + STALE_MS, value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function cachedRead<T>(key: string, read: () => Promise<T>): Promise<T> {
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
