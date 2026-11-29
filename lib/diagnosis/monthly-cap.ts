import { Redis } from "@upstash/redis";
import {
  AI_COST_KEY_PREFIX,
  createMemoryCostStore,
  createRedisCostStore,
  type CostStore,
} from "@/lib/ai/cost-budget";
import { usagePeriod } from "@/lib/billing/period";
import { localYmd, normalizeTimeZone, zonedMidnightUtc } from "@/lib/tz";

// Module 11.3 (S111) - the per-month diagnosis cap (feature-matrix limit `ai-diagnoses`), enforced in the diagnose path.
// It reuses the 11.4 atomic reserve/release primitive (one Lua compare-and-increment, no read-then-write window) on a
// counter keyed by the TENANT-LOCAL calendar month (lib/tz.ts), so the month rolls over at local midnight on the 1st.
// Key: ratelimit:ai-cost:{tenantId}:diagnoses-month:{YYYY-MM}  (inside the documented ratelimit:ai-cost namespace).
// A Redis outage degrades to a bounded per-process counter - never fail-open on the cap itself.

const KEY_TTL_MARGIN_S = 3 * 86_400;

export interface MonthWindow {
  /** "YYYY-MM" in the tenant's timezone. */
  month: string;
  /** The instant the cap resets: local midnight at the start of the next month. */
  resetsAt: Date;
}

/**
 * Audit C-008: with a billing anchor the window is the tenant BILLING period (SRS 2.3.2: AI counters reset on the billing-cycle anniversary), the
 * same period the billing usage page counts, so "used / cap" can never disagree between the two. Without an anchor: tenant-local calendar month.
 */
export function monthWindow(now: Date, timeZone: string, anchor?: Date | null): MonthWindow {
  const tz = normalizeTimeZone(timeZone);
  if (anchor) {
    const p = usagePeriod(anchor, now);
    return { month: "p" + p.start.toISOString().slice(0, 10), resetsAt: p.end };
  }
  const { y, m } = localYmd(now, tz);
  return { month: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`, resetsAt: zonedMidnightUtc(y, m + 1, 1, tz) };
}

export function diagnosisMonthKey(tenantId: string, month: string): string {
  return `${AI_COST_KEY_PREFIX}${tenantId}:diagnoses-month:${month}`;
}

export interface MonthlyState {
  used: number;
  /** null = no cap on this plan. */
  cap: number | null;
  exhausted: boolean;
  resetsAt: Date;
  /** ISO date (YYYY-MM-DD) of the reset in the tenant timezone, for display. */
  resetDateLabel: string;
}

export interface MonthlyReservation extends MonthlyState {
  allowed: boolean;
  /** Pass back to release() so the give-back hits the same month's counter even across a rollover. */
  key: string | null;
}

export interface MonthlyCapDeps {
  store: CostStore | (() => CostStore);
  fallback: CostStore;
  read(key: string): Promise<number | null>;
  getLimits(tenantId: string): Promise<{ cap: number | null; timezone: string; anchor?: Date | null } | null>;
  now(): Date;
}

export function formatResetDate(resetsAt: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: normalizeTimeZone(timeZone), day: "numeric", month: "long", year: "numeric" }).format(resetsAt);
}

let redis: Redis | null = null;
function getRedis(): Redis {
  return (redis ??= new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! }));
}
let redisStore: CostStore | null = null;
const memory = createMemoryCostStore();

async function dbLimits(tenantId: string): Promise<{ cap: number | null; timezone: string; anchor: Date } | null> {
  const [{ prisma }, { getFeatureFlag }] = await Promise.all([import("@/lib/prisma"), import("@/lib/billing/feature-flags")]);
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, timezone: true, billingAnniversary: true, priceLockedAt: true, createdAt: true } });
  if (!t) return null;
  const flag = await getFeatureFlag(t.plan, "ai-diagnoses");
  return { cap: flag?.numericLimit ?? null, timezone: t.timezone, anchor: t.billingAnniversary ?? t.priceLockedAt ?? t.createdAt };
}

export const defaultMonthlyCapDeps: MonthlyCapDeps = {
  store: () => (redisStore ??= createRedisCostStore(getRedis() as unknown as Parameters<typeof createRedisCostStore>[0])),
  fallback: memory,
  async read(key) {
    const v = await getRedis().get<number | string | null>(key);
    return v === null || v === undefined ? null : Number(v);
  },
  getLimits: dbLimits,
  now: () => new Date(),
};

const resolve = (s: MonthlyCapDeps["store"]): CostStore => (typeof s === "function" ? s() : s);

function state(used: number, cap: number | null, w: MonthWindow, tz: string): MonthlyState {
  return { used, cap, exhausted: cap !== null && used >= cap, resetsAt: w.resetsAt, resetDateLabel: formatResetDate(w.resetsAt, tz) };
}

/** Atomically takes one diagnosis from this tenant's monthly allowance. cap null = unlimited (nothing is counted). */
export async function reserveMonthlyDiagnosis(tenantId: string, deps: MonthlyCapDeps = defaultMonthlyCapDeps): Promise<MonthlyReservation> {
  const limits = await deps.getLimits(tenantId);
  const now = deps.now();
  const tz = normalizeTimeZone(limits?.timezone);
  const w = monthWindow(now, tz, limits?.anchor);
  if (!limits || limits.cap === null) return { ...state(0, null, w, tz), allowed: true, key: null };
  const key = diagnosisMonthKey(tenantId, w.month);
  const expireAt = Math.floor(w.resetsAt.getTime() / 1000) + KEY_TTL_MARGIN_S;
  let r: { allowed: boolean; totalMicro: number };
  try {
    r = await resolve(deps.store).reserve(key, 1, limits.cap, expireAt);
  } catch (err) {
    console.error("[diagnosis-cap] Redis unavailable; using bounded in-process counter", (err as Error).message);
    r = await deps.fallback.reserve(key, 1, limits.cap, expireAt);
  }
  return { ...state(r.totalMicro, limits.cap, w, tz), allowed: r.allowed, key };
}

/** Gives back a reservation whose scan never reached the paid vendor call. Best effort; an over-count only tightens the cap. */
export async function releaseMonthlyDiagnosis(key: string | null, deps: MonthlyCapDeps = defaultMonthlyCapDeps): Promise<void> {
  if (!key) return;
  try {
    const s = resolve(deps.store);
    if (s.release) await s.release(key, 1);
    else await deps.fallback.release?.(key, 1);
  } catch (err) {
    console.error("[diagnosis-cap] release failed; reservation stays counted", (err as Error).message);
  }
}

/** Read-only view for the storefront page and the dashboard. Never increments. Unavailable store -> not exhausted (the diagnose path still enforces). */
export async function getMonthlyDiagnosisState(tenantId: string, deps: MonthlyCapDeps = defaultMonthlyCapDeps): Promise<MonthlyState | null> {
  const limits = await deps.getLimits(tenantId);
  if (!limits) return null;
  const tz = normalizeTimeZone(limits.timezone);
  const w = monthWindow(deps.now(), tz, limits.anchor);
  if (limits.cap === null) return state(0, null, w, tz);
  let used = 0;
  try {
    used = Math.max(0, (await deps.read(diagnosisMonthKey(tenantId, w.month))) ?? 0);
  } catch {
    const e = (deps.fallback as ReturnType<typeof createMemoryCostStore>)._map?.get(diagnosisMonthKey(tenantId, w.month));
    used = e?.v ?? 0;
  }
  return state(used, limits.cap, w, tz);
}
