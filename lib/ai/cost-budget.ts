import { Redis } from "@upstash/redis";
import { BudgetExhaustedAiError } from "@/lib/ai/resilience";

// Module 11.4 (SRS 5.6 / 5.6a) - the tenant-wide DAILY AI cost cap, reconciled against ONE CENTRALIZED Redis
// counter (never the edge-distributed sliding window) and checked server-side immediately before a paid
// vendor call. Contract used by 11.1/11.2/11.3: checkAndReserveAiCostBudget(tenantId, vendor, estimatedCost).
//
// Key (exact, documented namespace; distinct from tenant:* / ratelimit:reset:* / ratelimit:contact:* and the
// sibling ratelimit:ai-chat:* / ratelimit:ai-diagnose:*):   ratelimit:ai-cost:{tenantId}:{vendor}:{YYYY-MM-DD}
//   - the date is the UTC date of the request; the key expires at the NEXT UTC MIDNIGHT (EXPIREAT), so the cap
//     resets on a fixed UTC boundary for every tenant (not tenant-local time).
//   - amounts are stored as integer micro-units (cost * 1e6) so INCRBY stays exact (no float drift).
// Atomicity: the compare-and-increment runs as ONE Lua script inside Redis (check cap, INCRBY, set EXPIREAT).
// There is no read-then-write window, so N concurrent requests near the cap admit exactly floor(remaining/cost).

export type AiVendor = "openai" | "kindwise";

export const AI_COST_KEY_PREFIX = "ratelimit:ai-cost:";
const MICRO = 1_000_000;
/** F-2033: share of the daily cap one instance may spend from its own in-process counter while Redis is down. */
export const FALLBACK_CAP_SHARE = 0.1;

/**
 * Daily caps per plan tier. openai = USD, kindwise = identification credits (the unit 11.3 reserves in).
 * These figures are an implementation decision of Module 11.4 (SRS names plan-tier caps but no numbers).
 */
export const DAILY_AI_CAPS: Record<"startup" | "standard" | "business", Record<AiVendor, number>> = {
  startup: { openai: 0.25, kindwise: 0 },
  standard: { openai: 1, kindwise: 0 },
  business: { openai: 5, kindwise: 40 },
};

export function dailyCapFor(plan: string, vendor: AiVendor): number {
  if (!Object.hasOwn(DAILY_AI_CAPS, plan)) return 0; // "constructor"/"__proto__" are not plans
  return (DAILY_AI_CAPS as Record<string, Record<AiVendor, number>>)[plan][vendor] ?? 0;
}

/** UTC date string used in the key. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Unix seconds of the next UTC midnight after `now`. */
export function nextUtcMidnightUnix(now: Date): number {
  return Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) / 1000);
}

export function aiCostKey(tenantId: string, vendor: AiVendor, now: Date): string {
  return `${AI_COST_KEY_PREFIX}${tenantId}:${vendor}:${utcDay(now)}`;
}

/** The single atomic primitive. `reserve` must execute compare + increment + expiry as one indivisible step. */
export interface CostStore {
  reserve(key: string, amountMicro: number, capMicro: number, expireAtUnix: number): Promise<{ allowed: boolean; totalMicro: number }>;
  /**
   * Optional, atomic give-back of a reservation whose paid call was never made / failed before spending.
   * Decrements by min(current, amount) in one step, so the counter never goes negative and a release can never
   * free more than is held. Stores without it simply keep the (conservative) over-count.
   */
  release?(key: string, amountMicro: number): Promise<{ totalMicro: number }>;
}

// KEYS[1]=counter  ARGV[1]=amount  ARGV[2]=cap  ARGV[3]=expireAt(unix seconds)
export const RESERVE_LUA = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local amt = tonumber(ARGV[1])
local cap = tonumber(ARGV[2])
if cur + amt > cap then
  return {0, cur}
end
local nxt = cur
if amt > 0 then
  nxt = redis.call('INCRBY', KEYS[1], amt)
  if redis.call('TTL', KEYS[1]) < 0 then
    redis.call('EXPIREAT', KEYS[1], tonumber(ARGV[3]))
  end
end
return {1, nxt}
`;

// KEYS[1]=counter  ARGV[1]=amount to give back. Never goes below 0.
export const RELEASE_LUA = `
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local amt = tonumber(ARGV[1])
if cur <= 0 or amt <= 0 then
  return cur
end
if amt > cur then
  amt = cur
end
return redis.call('DECRBY', KEYS[1], amt)
`;

interface EvalCapable {
  eval(script: string, keys: string[], args: unknown[]): Promise<unknown>;
}

export function createRedisCostStore(redis: EvalCapable): CostStore {
  return {
    async reserve(key, amountMicro, capMicro, expireAtUnix) {
      const out = (await redis.eval(RESERVE_LUA, [key], [amountMicro, capMicro, expireAtUnix])) as [number, number];
      return { allowed: Number(out[0]) === 1, totalMicro: Number(out[1]) };
    },
    async release(key, amountMicro) {
      const out = await redis.eval(RELEASE_LUA, [key], [amountMicro]);
      return { totalMicro: Number(out) };
    },
  };
}

/** Per-process fallback used only if Redis is unreachable: still atomic (single JS tick), still bounded per process. */
export function createMemoryCostStore(): CostStore & { _map: Map<string, { v: number; exp: number }> } {
  const map = new Map<string, { v: number; exp: number }>();
  return {
    _map: map,
    async reserve(key, amountMicro, capMicro, expireAtUnix) {
      const now = Date.now() / 1000;
      let e = map.get(key);
      if (!e || e.exp <= now) {
        e = { v: 0, exp: expireAtUnix };
        map.set(key, e);
      }
      if (e.v + amountMicro > capMicro) return { allowed: false, totalMicro: e.v };
      e.v += amountMicro;
      return { allowed: true, totalMicro: e.v };
    },
    async release(key, amountMicro) {
      const e = map.get(key);
      if (!e) return { totalMicro: 0 };
      e.v = Math.max(0, e.v - Math.min(e.v, Math.max(0, amountMicro)));
      return { totalMicro: e.v };
    },
  };
}

export interface CostBudgetDeps {
  store: CostStore | (() => CostStore);
  fallback: CostStore;
  getPlan(tenantId: string): Promise<string | null>;
  now(): Date;
}

let redisStore: CostStore | null = null;
function defaultStore(): CostStore {
  if (!redisStore) {
    const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    redisStore = createRedisCostStore(redis as unknown as EvalCapable);
  }
  return redisStore;
}

const PLAN_TTL_MS = 60_000;
const planCache = new Map<string, { plan: string | null; at: number }>();
async function dbGetPlan(tenantId: string): Promise<string | null> {
  const hit = planCache.get(tenantId);
  if (hit && Date.now() - hit.at < PLAN_TTL_MS) return hit.plan;
  const { prisma } = await import("@/lib/prisma"); // Tenant is the RLS root: plain read by primary key
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
  const plan = t?.plan ?? null;
  planCache.set(tenantId, { plan, at: Date.now() });
  return plan;
}

const memoryFallback = createMemoryCostStore();
const defaultDeps: CostBudgetDeps = { store: defaultStore, fallback: memoryFallback, getPlan: dbGetPlan, now: () => new Date() };

function resolveStore(s: CostBudgetDeps["store"]): CostStore {
  return typeof s === "function" ? s() : s;
}

/**
 * Atomically reserve `estimatedCost` against an explicit cap for a counter owner id (a tenant id, or the
 * platform's own moderation budget). Fails SAFE on a Redis outage (per-process counter, still capped).
 */
export async function reserveAgainstCap(
  ownerId: string,
  vendor: AiVendor,
  estimatedCost: number,
  cap: number,
  deps: Pick<CostBudgetDeps, "store" | "fallback" | "now"> = defaultDeps,
): Promise<{ allowed: boolean; totalMicro: number }> {
  // A negative estimate is a caller bug (or a bypass attempt to free-ride on the cap): fail closed, never admit it as 0.
  if (!Number.isFinite(estimatedCost) || estimatedCost < 0 || !Number.isFinite(cap)) return { allowed: false, totalMicro: 0 };
  const amount = Math.max(0, Math.round(estimatedCost * MICRO));
  const capMicro = Math.max(0, Math.round(cap * MICRO));
  const now = deps.now();
  const key = aiCostKey(ownerId, vendor, now);
  const exp = nextUtcMidnightUnix(now);
  try {
    return await resolveStore(deps.store).reserve(key, amount, capMicro, exp);
  } catch (err) {
    console.error("[ai-cost] Redis unavailable; using bounded in-process counter", (err as Error).message);
    // F-2033: every serverless instance has its own counter, so during a Redis outage each may spend only a small share of the cap (fail toward not spending).
    return deps.fallback.reserve(key, amount, Math.floor(capMicro * FALLBACK_CAP_SHARE), exp);
  }
}

export async function checkAndReserveAiCostBudget(
  tenantId: string,
  vendor: AiVendor,
  estimatedCost: number,
  deps: CostBudgetDeps = defaultDeps,
): Promise<{ allowed: boolean }> {
  if (!tenantId) return { allowed: false };
  const plan = await deps.getPlan(tenantId);
  if (!plan) return { allowed: false }; // unknown tenant: never spend on its behalf
  const r = await reserveAgainstCap(tenantId, vendor, estimatedCost, dailyCapFor(plan, vendor), deps);
  return { allowed: r.allowed };
}

/**
 * Give back a reservation made by checkAndReserveAiCostBudget when the paid call was never made or failed before
 * spending. Best effort and conservative: on any store problem (or a store without `release`) the reservation
 * stays counted - an over-count only makes the cap stricter, never looser. The key embeds the UTC date, so a
 * release after midnight touches the new day's counter at most down to 0 (never negative).
 */
export async function releaseAiCostBudget(
  tenantId: string,
  vendor: AiVendor,
  estimatedCost: number,
  deps: Pick<CostBudgetDeps, "store" | "fallback" | "now"> = defaultDeps,
): Promise<void> {
  if (!tenantId || !Number.isFinite(estimatedCost) || estimatedCost <= 0) return;
  const amount = Math.round(estimatedCost * MICRO);
  const key = aiCostKey(tenantId, vendor, deps.now());
  try {
    const store = resolveStore(deps.store);
    if (store.release) await store.release(key, amount);
    else if (deps.fallback.release) await deps.fallback.release(key, amount);
  } catch (err) {
    console.error("[ai-cost] release failed; reservation stays counted", (err as Error).message);
  }
}

/** Same as checkAndReserveAiCostBudget but throws BudgetExhaustedAiError (429 ai_budget_exhausted) when capped. */
export async function reserveAiCostBudgetOrThrow(
  tenantId: string,
  vendor: AiVendor,
  estimatedCost: number,
  deps: CostBudgetDeps = defaultDeps,
): Promise<void> {
  const r = await checkAndReserveAiCostBudget(tenantId, vendor, estimatedCost, deps);
  if (!r.allowed)
    throw new BudgetExhaustedAiError("Daily AI cost cap reached", { vendor, userMessage: "Daily limit reached, try again tomorrow" });
}

/**
 * Module 12.6 - READ-ONLY accessor for the Dashboard Home AI-usage widget. Reads the SAME Redis
 * counter (aiCostKey) and the SAME cap (dailyCapFor) that checkAndReserveAiCostBudget enforces,
 * with a plain GET: it never increments, reserves or sets expiry. Counter is in micro-units; the
 * result is in vendor units (USD for openai). Window is the UTC day, exactly as enforced (11.4
 * has a DAILY cap, not a monthly one). On any store error it returns used = 0 with `available:false`.
 */
export interface CostReader {
  get(key: string): Promise<number | null>;
}

let redisReader: CostReader | null = null;
function defaultReader(): CostReader {
  if (!redisReader) {
    const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    redisReader = {
      async get(key) {
        const v = await redis.get<number | string | null>(key);
        return v === null || v === undefined ? null : Number(v);
      },
    };
  }
  return redisReader;
}

export async function getAiCostUsageForTenant(
  tenantId: string,
  deps: { reader?: CostReader | (() => CostReader); getPlan?: (id: string) => Promise<string | null>; now?: () => Date; readTimeoutMs?: number } = {},
): Promise<{ used: number; cap: number; available: boolean }> {
  if (!tenantId) return { used: 0, cap: 0, available: false };
  const plan = await (deps.getPlan ?? dbGetPlan)(tenantId);
  if (!plan) return { used: 0, cap: 0, available: false };
  const cap = dailyCapFor(plan, "openai");
  const now = (deps.now ?? (() => new Date()))();
  try {
    const reader = typeof deps.reader === "function" ? deps.reader() : (deps.reader ?? defaultReader());
    // A hung Redis must not hold the dashboard stream open: bounded read, then "unavailable".
    let timer: ReturnType<typeof setTimeout> | undefined;
    const micro = await Promise.race([
      reader.get(aiCostKey(tenantId, "openai", now)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("usage read timed out")), deps.readTimeoutMs ?? 2000);
      }),
    ]).finally(() => clearTimeout(timer));
    return { used: Math.max(0, (micro ?? 0) / MICRO), cap, available: true };
  } catch (err) {
    console.error("[ai-cost] usage read failed", (err as Error).message);
    return { used: 0, cap, available: false };
  }
}
