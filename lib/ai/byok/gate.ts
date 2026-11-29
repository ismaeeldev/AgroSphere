// The BYOK admission gate for ONE chat message (R-22..R-26, R-31). Replaces the legacy "platform daily cap" reservation ONLY when
// AI_BYOK_ENFORCED is on AND the tenant is not the demo AND the call is not on the legacy/transition platform cap. Otherwise the
// legacy reservation runs exactly as before (demo and flag-off behaviour untouched, section 11).
//
// own key  -> company limits (daily/monthly messages and spend, tenant timezone), counters in Redis, DB ledger sum if Redis is down
// trial    -> weekly message count + global daily ceiling, counters in Redis, FAILS CLOSED if Redis is down
// Messages count once per message (first reservation); spend is reserved on every call and reconciled at the end.
import { aiCtx, AiKeyRefusedError, getProviderKey, type AiCallCtx } from "./context";
import { byokEnforced } from "@/lib/ai/keys";
import { getTenantAiSettings } from "./tenant-settings";
import { getTrialSettings } from "./trial-settings";
import { reserveAll, releaseAll, type CounterStore, type Want } from "./reserve";
import { nextWeekResetUtc, nextUtcMidnight, secondsUntilTzDayEnds, tzDayKey, tzDayStart, tzMonthKey, tzMonthStart, utcDayKey, weekStartUtc } from "./windows";
import { warnOnce, type WarningKind } from "./warnings";

export const AI_UNAVAILABLE_MESSAGE = "The assistant is not available right now. Please contact the company directly.";
export const AI_LIMIT_MESSAGE = "The assistant has reached its limit for now. Please try again later or contact the company directly.";

export interface GateDecision {
  allowed: boolean;
  message?: string;
  code?: "ai_unavailable" | "ai_limit";
}
export interface GateDeps {
  store: CounterStore;
  timezone(tenantId: string): Promise<string>;
  /** DB fallback when Redis is down (own key): spend micro and message count since `since`. */
  ledgerSince(tenantId: string, since: Date): Promise<{ spendMicro: number; messages: number }>;
  now(): Date;
  warn(tenantId: string, kind: WarningKind, period: string, detail: { provider?: string; limit?: string }): Promise<unknown>;
}

const toUnix = (d: Date) => Math.floor(d.getTime() / 1000);

export async function gateReserve(tenantId: string, estimatedUsd: number, legacy: () => Promise<{ allowed: boolean }>, deps: GateDeps = defaultGateDeps()): Promise<GateDecision> {
  const ctx = aiCtx();
  if (!ctx || ctx.tenantId !== tenantId || !byokEnforced()) return legacy();
  let source: string;
  try {
    source = (await getProviderKey("openai")).source;
  } catch (e) {
    if (!(e instanceof AiKeyRefusedError)) throw e;
    if (e.reason === "tenant_unknown" || e.reason === "plan_not_allowed" || e.reason === "no_key" || e.reason === "platform_key_missing" || e.reason === "trial_disabled" || e.reason === "no_context") {
      return { allowed: false, message: AI_UNAVAILABLE_MESSAGE, code: "ai_unavailable" };
    }
    // own key invalid / out of credit: only an opted-in Anthropic fallback may still answer (R-3); never the trial or platform key.
    const s = await getTenantAiSettings(tenantId).catch(() => null);
    if (!s?.fallbackEnabled) return { allowed: false, message: AI_UNAVAILABLE_MESSAGE, code: "ai_unavailable" };
    source = "tenant";
    // F-3000: the opted-in fallback answers on the SAME company limits, including the spend caps (it must not spend uncapped).
  }
  if (source === "demo" || source === "platform_legacy") return legacy();

  const now = deps.now();
  const firstCall = !ctx.messageCounted;
  const spendMicro = Math.max(0, Math.round(estimatedUsd * 1_000_000));

  if (source === "trial") {
    const t = await getTrialSettings();
    if (t.killSwitch) return { allowed: false, message: AI_UNAVAILABLE_MESSAGE, code: "ai_unavailable" };
    const wants: Want[] = [];
    if (firstCall) {
      const wk = weekStartUtc(now);
      wants.push({ key: `ai:trial:${tenantId}:w:${toUnix(wk)}:msgs`, amount: 1, cap: t.weeklyMessages, expireAtUnix: toUnix(nextWeekResetUtc(now)) + 86400 });
      wants.push({ key: `ai:trial:global:${utcDayKey(now)}:msgs`, amount: 1, cap: t.globalDailyCeiling, expireAtUnix: toUnix(nextUtcMidnight(now)) + 86400 });
    }
    const r = await reserveAll(deps.store, wants, { onStoreError: "closed" }); // trial on platform keys fails closed
    if (!r.ok) return { allowed: false, message: r.reason === "limit" ? AI_LIMIT_MESSAGE : AI_UNAVAILABLE_MESSAGE, code: r.reason === "limit" ? "ai_limit" : "ai_unavailable" };
    if (firstCall) {
      ctx.messageCounted = true;
      ctx.messageHeld.push(...r.held);
    }
    return { allowed: true };
  }

  // own key
  const s = await getTenantAiSettings(tenantId);
  const tz = await deps.timezone(tenantId);
  const day = tzDayKey(now, tz);
  const month = tzMonthKey(now, tz);
  const dayTtl = toUnix(now) + secondsUntilTzDayEnds(now, tz) + 86400;
  const monthTtl = toUnix(now) + 32 * 86400;
  const wants: Want[] = [];
  if (firstCall && s.dailyMessages !== null) wants.push({ key: `ai:co:${tenantId}:d:${day}:msgs`, amount: 1, cap: s.dailyMessages, expireAtUnix: dayTtl });
  if (firstCall && s.monthlyMessages !== null) wants.push({ key: `ai:co:${tenantId}:m:${month}:msgs`, amount: 1, cap: s.monthlyMessages, expireAtUnix: monthTtl });
  if (s.dailySpendMicro !== null) wants.push({ key: `ai:co:${tenantId}:d:${day}:spend`, amount: spendMicro, cap: s.dailySpendMicro, expireAtUnix: dayTtl });
  if (s.monthlySpendMicro !== null) wants.push({ key: `ai:co:${tenantId}:m:${month}:spend`, amount: spendMicro, cap: s.monthlySpendMicro, expireAtUnix: monthTtl });
  if (!wants.length) {
    if (firstCall) ctx.messageCounted = true;
    return { allowed: true };
  }
  const r = await reserveAll(deps.store, wants, { onStoreError: "closed" });
  if (!r.ok && r.reason === "store_down") {
    // Redis down: a company's own key keeps working with limits counted from the ledger (slower, still correct).
    // F-3001: every configured window is checked (tenant-local day AND month), not a rolling 24 h that ignores the monthly limits.
    const usedDay = await deps.ledgerSince(tenantId, tzDayStart(now, tz)).catch(() => null);
    const usedMonth = s.monthlySpendMicro !== null || s.monthlyMessages !== null ? await deps.ledgerSince(tenantId, tzMonthStart(now, tz)).catch(() => null) : null;
    const needMonth = s.monthlySpendMicro !== null || s.monthlyMessages !== null;
    const over =
      (usedDay && ((s.dailySpendMicro !== null && usedDay.spendMicro + spendMicro > s.dailySpendMicro) || (s.dailyMessages !== null && usedDay.messages + 1 > s.dailyMessages))) ||
      (usedMonth && ((s.monthlySpendMicro !== null && usedMonth.spendMicro + spendMicro > s.monthlySpendMicro) || (s.monthlyMessages !== null && usedMonth.messages + 1 > s.monthlyMessages)));
    if (!usedDay || (needMonth && !usedMonth) || over) return { allowed: false, message: AI_LIMIT_MESSAGE, code: "ai_limit" };
    if (firstCall) ctx.messageCounted = true;
    return { allowed: true };
  }
  if (!r.ok) {
    void deps.warn(tenantId, "limit_100", `${r.key?.includes(":m:") ? month : day}:${r.key?.endsWith("spend") ? "spend" : "msgs"}`, { limit: r.key?.endsWith("spend") ? "spending" : "message" });
    return { allowed: false, message: AI_LIMIT_MESSAGE, code: "ai_limit" };
  }
  if (firstCall) ctx.messageCounted = true;
  // 80% warning (R-28): once per (window, kind), deduped by the unique AiWarningState row; the notification never blocks the answer.
  for (const [key, t] of Object.entries(r.totals)) {
    if (t.cap > 0 && t.total * 100 >= t.cap * 80) void deps.warn(tenantId, "limit_80", key.split(":").slice(3).join(":"), { limit: key.endsWith(":spend") ? "spending" : "message" });
  }
  ctx.messageHeld.push(...r.held.filter((h) => h.key.endsWith(":msgs")));
  ctx.spendHeld.push(...r.held.filter((h) => h.key.endsWith(":spend")));
  return { allowed: true };
}

/** Gives back a spend reservation when no paid call succeeded (matches the legacy releaseBudget contract). */
export async function gateRelease(tenantId: string, estimatedUsd: number, legacy: () => Promise<void>, deps: GateDeps = defaultGateDeps()): Promise<void> {
  const ctx = aiCtx();
  if (!ctx || ctx.tenantId !== tenantId || !byokEnforced()) return legacy();
  const micro = Math.max(0, Math.round(estimatedUsd * 1_000_000));
  const mine = ctx.spendHeld.filter((h) => h.amount > 0);
  if (!mine.length) return legacy();
  await releaseAll(deps.store, mine.map((h) => ({ key: h.key, amount: Math.min(h.amount, micro) })));
}

/**
 * End of message. Delivered: reconcile own-key spend reservations to the real recorded cost (unmeasured calls keep the full
 * reservation as the charge, R-17). Failed before an answer: release the message count (R-25, a failed message does not count).
 */
export async function gateFinalize(outcome: "delivered" | "failed", ctx: AiCallCtx | undefined = aiCtx(), deps: GateDeps = defaultGateDeps()): Promise<void> {
  if (!ctx || !byokEnforced()) return;
  if (outcome === "failed") await releaseAll(deps.store, ctx.messageHeld);
  ctx.messageHeld = [];
  if (ctx.spendHeld.length && ctx.unmeasured === 0) {
    const reserved = ctx.spendHeld.reduce((a, h) => a + h.amount, 0) / ctx.spendHeld.length; // one amount mirrored on daily+monthly counters
    const extra = Math.max(0, Math.round(reserved - ctx.recordedMicro));
    if (extra > 0) await releaseAll(deps.store, ctx.spendHeld.map((h) => ({ key: h.key, amount: Math.min(h.amount, extra) })));
  }
  ctx.spendHeld = [];
}

let gateDeps_: GateDeps | null = null;
export function defaultGateDeps(): GateDeps {
  return (gateDeps_ ??= {
    store: lazyRedisStore(),
    async timezone(tenantId) {
      const { prisma } = await import("@/lib/prisma");
      const { normalizeTimeZone } = await import("@/lib/tz");
      return normalizeTimeZone((await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }))?.timezone);
    },
    async ledgerSince(tenantId, since) {
      const { withTenantContext } = await import("@/lib/auth-db");
      const rows = await withTenantContext(tenantId, (tx) => tx.aiUsageEvent.findMany({ where: { tenantId, createdAt: { gte: since }, keySource: "tenant" }, select: { costMicro: true, reservedMicro: true, status: true, feature: true } }));
      return { spendMicro: rows.reduce((a, r) => a + (r.status === "unmeasured" ? r.reservedMicro : (r.costMicro ?? 0)), 0), messages: rows.filter((r) => r.feature === "chat" || r.feature === "tools").length };
    },
    now: () => new Date(),
    warn: (t, k, p, d) => warnOnce(t, k, p, d),
  });
}

export function lazyRedisStore(): CounterStore {
  let inner: CounterStore | null = null;
  const get = async (): Promise<CounterStore> => {
    if (inner) return inner;
    const { Redis } = await import("@upstash/redis");
    const { RESERVE_LUA, RELEASE_LUA } = await import("@/lib/ai/cost-budget");
    const redis = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    inner = {
      async reserve(key, amount, cap, exp) {
        const out = (await redis.eval(RESERVE_LUA, [key], [amount, cap, exp])) as [number, number];
        return { allowed: Number(out[0]) === 1, total: Number(out[1]) };
      },
      async release(key, amount) {
        return redis.eval(RELEASE_LUA, [key], [amount]);
      },
    };
    return inner;
  };
  return { reserve: async (k, a, c, e) => (await get()).reserve(k, a, c, e), release: async (k, a) => (await get()).release(k, a) };
}
