import { Redis } from "@upstash/redis";

// Module 14.1 - the ONE counter-store abstraction behind every rate limit in the project.
// The shape is the subset of the Upstash Redis client the codebase already used (incr/expire/ttl), so the real
// client, every previously-injected test fake and the in-memory fallback are all interchangeable.
export interface CounterStore {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
  ttl?(key: string): Promise<number>;
  get?(key: string): Promise<unknown>;
  set?(key: string, value: string, opts?: { ex?: number }): Promise<unknown>;
  del?(key: string): Promise<unknown>;
}

/** In-process store: per-process only (resets on cold start), so it is a FALLBACK, never the primary. */
export function createMemoryStore(now: () => number = Date.now, defaultWindowSeconds = 60): CounterStore {
  const map = new Map<string, { value: number | string; resetAt: number }>();
  const live = (key: string) => {
    const e = map.get(key);
    if (e && e.resetAt <= now()) {
      map.delete(key);
      return undefined;
    }
    return e;
  };
  return {
    async incr(key) {
      let e = live(key);
      if (!e) {
        e = { value: 0, resetAt: now() + defaultWindowSeconds * 1000 };
        map.set(key, e);
      }
      e.value = Number(e.value) + 1;
      return e.value as number;
    },
    async expire(key, seconds) {
      const e = live(key);
      if (e) e.resetAt = now() + seconds * 1000;
      return e ? 1 : 0;
    },
    async ttl(key) {
      const e = live(key);
      return e ? Math.max(1, Math.ceil((e.resetAt - now()) / 1000)) : -2;
    },
    async get(key) {
      return live(key)?.value ?? null;
    },
    async set(key, value, opts) {
      map.set(key, { value, resetAt: now() + (opts?.ex ?? 86_400) * 1000 });
      return "OK";
    },
    async del(key) {
      return map.delete(key) ? 1 : 0;
    },
  };
}

export const processMemoryStore: CounterStore = createMemoryStore();

let redisSingleton: Redis | null = null;
let testOverride: CounterStore | null = null;
/** Lazy: constructing the client at import time made every importer pay for (and crash on) missing env. */
export function getRedisStore(): CounterStore {
  if (testOverride) return testOverride;
  redisSingleton ??= new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  });
  return redisSingleton as unknown as CounterStore;
}

/** Test hook: route every default-store limiter to a fake. Pass null to restore the real Redis client. */
export function setDefaultStoreForTests(store: CounterStore | null): void {
  testOverride = store;
}

