import { Redis } from "@upstash/redis";
import { CACHE_TTL_SECONDS } from "./shared";

// Module 13.2 - short server-side result cache for the BYPASSRLS aggregates. Keys are built ONLY from whitelisted parameters
// (lib/platform-analytics/shared.ts key builders), under the analytics:* prefix (distinct from tenant:* / ratelimit:*), so one
// key can never serve another window's data. Values are platform aggregates for Super Admin only; nothing tenant-visible is cached.
// A cache failure never fails the request: it falls through to the query. Errors are never cached.

export interface KvStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  mget(keys: string[]): Promise<(string | null)[]>;
}

let defaultStore: KvStore | null = null;
export function getKvStore(): KvStore {
  if (!defaultStore) {
    const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    const toStr = (v: unknown): string | null => (v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v));
    defaultStore = {
      async get(key) { return toStr(await redis.get(key)); },
      async set(key, value, ttl) { await redis.set(key, value, { ex: ttl }); },
      async mget(keys) { return keys.length === 0 ? [] : (await redis.mget(...keys)).map(toStr); },
    };
  }
  return defaultStore;
}

export async function cached<T>(key: string, compute: () => Promise<T>, opts: { store?: KvStore; ttl?: number } = {}): Promise<T> {
  const store = opts.store ?? safeStore();
  if (store) {
    try {
      const hit = await store.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch {
      /* cache read failure: compute */
    }
  }
  const value = await compute();
  if (store) {
    try {
      await store.set(key, JSON.stringify(value), opts.ttl ?? CACHE_TTL_SECONDS);
    } catch {
      /* cache write failure is non-fatal */
    }
  }
  return value;
}

function safeStore(): KvStore | null {
  try {
    return getKvStore();
  } catch {
    return null;
  }
}
