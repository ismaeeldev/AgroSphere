import { limit } from "@/lib/rate-limit/limit";
import { createMemoryStore, type CounterStore as BaseStore } from "@/lib/rate-limit/store";
import { IMPORT_LIMITS } from "./constants";

// Module 12.1 - per-tenant hourly cap on import uploads: fixed hour bucket `ratelimit:product-import:{tenantId}:{bucket}`.
// Module 14.1: shared limiter; if the store throws, an in-process counter takes over (bounded, never open).
export interface CounterStore {
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export const memoryStore: CounterStore = (() => {
  const m = createMemoryStore();
  return {
    async incr(key, ttl) {
      const n = await m.incr(key);
      if (n === 1) await m.expire(key, ttl);
      return n;
    },
  };
})();

function toBase(store: CounterStore): BaseStore {
  let ttl = 3600;
  return {
    incr: (key) => store.incr(key, ttl),
    expire: async (_k, s) => {
      ttl = s;
    },
  };
}

export const PRODUCT_EXPORT_RATE = { max: 10, windowSec: 10 * 60 } as const;

/** Catalog export streams every product row, so it is throttled per tenant+user (10 per 10 minutes); a store outage fails open (logged). */
export async function checkProductExportRateLimit(tenantId: string, userId: string, store?: CounterStore): Promise<boolean> {
  const r = await limit({
    prefix: "ratelimit:product-export",
    key: `${tenantId}:${userId}`,
    limit: PRODUCT_EXPORT_RATE.max,
    windowSec: PRODUCT_EXPORT_RATE.windowSec,
    onError: "open",
    store: store ? toBase(store) : undefined,
    logTag: "product-export",
  });
  return r.success;
}

export async function checkImportRateLimit(
  tenantId: string,
  store?: CounterStore,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const bucket = Math.floor(now / 3_600_000);
  const r = await limit({
    prefix: "ratelimit:product-import",
    key: `${tenantId}:${bucket}`,
    limit: IMPORT_LIMITS.importsPerHour,
    windowSec: 3600,
    onError: "memory",
    store: store ? toBase(store) : undefined,
    logTag: "product-import",
  });
  return { allowed: r.success, retryAfterSeconds: Math.max(1, 3600 - Math.floor((now / 1000) % 3600)) };
}
