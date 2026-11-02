import { Redis } from "@upstash/redis";
import { IMPORT_LIMITS } from "./constants";

// Module 12.1 - per-tenant hourly cap on import uploads. Upstash fixed hour bucket; if Redis is
// unavailable an in-process counter takes over (fail-safe, never fail-open without a bound).

export interface CounterStore {
  incr(key: string, ttlSeconds: number): Promise<number>;
}

let redis: Redis | null = null;
const memory = new Map<string, { n: number; exp: number }>();

export const memoryStore: CounterStore = {
  async incr(key, ttl) {
    const now = Date.now();
    const cur = memory.get(key);
    if (!cur || cur.exp <= now) {
      memory.set(key, { n: 1, exp: now + ttl * 1000 });
      return 1;
    }
    cur.n++;
    return cur.n;
  },
};

const redisStore: CounterStore = {
  async incr(key, ttl) {
    redis ??= new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, ttl);
    return n;
  },
};

export async function checkImportRateLimit(
  tenantId: string,
  store: CounterStore = redisStore,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const bucket = Math.floor(now / 3_600_000);
  const key = `ratelimit:product-import:${tenantId}:${bucket}`;
  let n: number;
  try {
    n = await store.incr(key, 3600);
  } catch {
    n = await memoryStore.incr(key, 3600);
  }
  return { allowed: n <= IMPORT_LIMITS.importsPerHour, retryAfterSeconds: Math.max(1, 3600 - Math.floor((now / 1000) % 3600)) };
}
