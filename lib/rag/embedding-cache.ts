import { createHash } from "node:crypto";

// Module 11 rg1 - query-embedding cache (Upstash Redis, namespace documented in docs/REDIS-KEY-NAMESPACE.md).
//   rag:qemb:v:{tenantId}:{sha256(normalized query)[0..32]}   value = base64(float32[1536]) ~ 8.2 KB, TTL 24 h
//   rag:qemb:n:{tenantId}                                      write counter (per-tenant size cap), TTL 24 h
// Keyed by TENANT + normalized query hash: the embedding of a string is tenant-independent, but keying per tenant means one
// tenant can neither read nor evict another tenant's entries and the per-tenant cap bounds memory. The cache holds only a
// hash and a vector (no query text, no PII). Size caps: <= MAX_VALUE_CHARS per value, <= TENANT_WRITES_PER_DAY new entries per
// tenant per day, plus a small in-process LRU in front. EVERY failure falls through to the real embedder (fail open).

export const EMBED_CACHE_TTL_SECONDS = 24 * 60 * 60;
export const TENANT_WRITES_PER_DAY = 1000;
export const MAX_VALUE_CHARS = 12_000;
export const MAX_QUERY_CHARS = 400;
export const MEMORY_ENTRIES = 300;
export const EMBED_DIMS = 1536;

export interface EmbedCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Increment and set the TTL on first use. Returns the new value. */
  incrWithTtl(key: string, ttlSeconds: number): Promise<number>;
}

export function normalizeQuery(q: string): string {
  return q.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").replace(/[\s?!.,;:]+$/g, "").trim();
}
export const queryHash = (q: string) => createHash("sha256").update(normalizeQuery(q)).digest("hex").slice(0, 32);
export const embedKey = (tenantId: string, q: string) => `rag:qemb:v:${tenantId}:${queryHash(q)}`;
export const embedCountKey = (tenantId: string) => `rag:qemb:n:${tenantId}`;

export function packVector(v: number[]): string {
  return Buffer.from(new Float32Array(v).buffer).toString("base64");
}
export function unpackVector(s: string): number[] | null {
  try {
    const b = Buffer.from(s, "base64");
    if (b.byteLength !== EMBED_DIMS * 4) return null;
    const f = new Float32Array(b.buffer, b.byteOffset, EMBED_DIMS);
    const out = Array.from(f);
    return out.every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
}

export function createMemoryStore(): EmbedCacheStore & { map: Map<string, string>; counters: Map<string, number> } {
  const map = new Map<string, string>();
  const counters = new Map<string, number>();
  return {
    map,
    counters,
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    incrWithTtl: async (k) => {
      const n = (counters.get(k) ?? 0) + 1;
      counters.set(k, n);
      return n;
    },
  };
}

let redisStore: EmbedCacheStore | null | undefined;
async function getRedisStore(): Promise<EmbedCacheStore | null> {
  if (redisStore !== undefined) return redisStore;
  redisStore = null;
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const { Redis } = await import("@upstash/redis");
      const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN });
      redisStore = {
        get: async (k) => {
          const v = await r.get<unknown>(k);
          return typeof v === "string" ? v : null;
        },
        set: async (k, v, ttl) => void (await r.set(k, v, { ex: ttl })),
        incrWithTtl: async (k, ttl) => {
          const n = await r.incr(k);
          if (n === 1) await r.expire(k, ttl);
          return n;
        },
      };
    } catch {
      redisStore = null;
    }
  }
  return redisStore;
}

export interface CachedEmbedStats {
  hits: number;
  misses: number;
  memoryHits: number;
  errors: number;
}

export type EmbedFnLike = (text: string) => Promise<number[]>;

export interface CachedEmbedder {
  (tenantId: string, text: string): Promise<{ vector: number[]; cached: boolean }>;
  stats: CachedEmbedStats;
}

/** Wraps an embedder with memory-LRU + Redis. `store` is injectable (tests); default is Upstash when configured. */
export function createCachedEmbedder(embed: EmbedFnLike, store?: EmbedCacheStore | null): CachedEmbedder {
  const lru = new Map<string, number[]>();
  const stats: CachedEmbedStats = { hits: 0, misses: 0, memoryHits: 0, errors: 0 };
  const touch = (k: string, v: number[]) => {
    lru.delete(k);
    lru.set(k, v);
    if (lru.size > MEMORY_ENTRIES) lru.delete(lru.keys().next().value as string);
  };
  const fn = (async (tenantId: string, text: string) => {
    const cacheable = text.length > 0 && text.length <= MAX_QUERY_CHARS;
    if (!cacheable) return { vector: await embed(text), cached: false };
    const key = embedKey(tenantId, text);
    const mem = lru.get(key);
    if (mem) {
      stats.hits++;
      stats.memoryHits++;
      touch(key, mem);
      return { vector: mem, cached: true };
    }
    const s = store === undefined ? await getRedisStore() : store;
    if (s) {
      try {
        const raw = await s.get(key);
        const v = raw ? unpackVector(raw) : null;
        if (v) {
          stats.hits++;
          touch(key, v);
          return { vector: v, cached: true };
        }
      } catch {
        stats.errors++;
      }
    }
    stats.misses++;
    const vector = await embed(text);
    touch(key, vector);
    if (s) {
      try {
        const packed = packVector(vector);
        if (packed.length <= MAX_VALUE_CHARS && (await s.incrWithTtl(embedCountKey(tenantId), EMBED_CACHE_TTL_SECONDS)) <= TENANT_WRITES_PER_DAY) {
          await s.set(key, packed, EMBED_CACHE_TTL_SECONDS);
        }
      } catch {
        stats.errors++;
      }
    }
    return { vector, cached: false };
  }) as CachedEmbedder;
  fn.stats = stats;
  return fn;
}
