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
  const row = (DAILY_AI_CAPS as Record<string, Record<AiVendor, number>>)[plan];
  return row ? row[vendor] : 0;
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
  if (!Number.isFinite(estimatedCost) || !Number.isFinite(cap)) return { allowed: false, totalMicro: 0 };
  const amount = Math.max(0, Math.round(estimatedCost * MICRO));
  const capMicro = Math.max(0, Math.round(cap * MICRO));
  const now = deps.now();
  const key = aiCostKey(ownerId, vendor, now);
  const exp = nextUtcMidnightUnix(now);
  try {
    return await resolveStore(deps.store).reserve(key, amount, capMicro, exp);
  } catch (err) {
    console.error("[ai-cost] Redis unavailable; using bounded in-process counter", (err as Error).message);
    return deps.fallback.reserve(key, amount, capMicro, exp);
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
