// The usage ledger (R-16..R-21). One AiUsageEvent per provider call: counts and tokens only, never prompts/answers/PII.
// Cost = tokens x the price SNAPSHOT stored on the row, integer micro-USD. Missing usage or an unpriced model => status
// "unmeasured" (never zero); the reservation stays as the charge until the daily reconcile closes it (R-17).
import { costMicro, priceFor, type Usage } from "./prices";

export type AiFeature = "chat" | "embedding" | "rerank" | "rewrite" | "tools" | "diagnosis";
export type UsageSource = "tenant" | "trial" | "demo" | "platform_legacy";

export interface UsageInput {
  tenantId: string;
  messageId?: string | null;
  feature: AiFeature;
  provider: string;
  model: string;
  keySource: UsageSource;
  /** What the provider reported; null = the provider reported nothing (aborted stream, missing field). */
  usage: Usage | null;
  /** The call failed (a billed failure still carries real usage). */
  failed?: boolean;
  /** The worst-case micro-USD reserved before the call (kept as the charge for unmeasured calls). */
  reservedMicro?: number;
  /** Kindwise identification credits. */
  units?: number;
}

export interface LedgerRow {
  tenantId: string;
  messageId: string | null;
  feature: AiFeature;
  provider: string;
  model: string;
  keySource: UsageSource;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  priceInMicroPerM: number | null;
  priceOutMicroPerM: number | null;
  costMicro: number | null;
  reservedMicro: number;
  status: "ok" | "failed" | "unmeasured";
  units: number | null;
}

export function buildLedgerRow(i: UsageInput): LedgerRow {
  const base = {
    tenantId: i.tenantId,
    messageId: i.messageId ?? null,
    feature: i.feature,
    provider: i.provider,
    model: i.model.slice(0, 80),
    keySource: i.keySource,
    reservedMicro: Math.max(0, Math.min(2_000_000_000, Math.round(Number.isFinite(i.reservedMicro) ? (i.reservedMicro as number) : 0))),
    units: i.units ?? null,
  };
  if (i.provider === "kindwise") {
    // Kindwise is billed in credits, not tokens: the unit count is the measurement.
    return { ...base, inputTokens: null, outputTokens: null, cachedTokens: null, priceInMicroPerM: null, priceOutMicroPerM: null, costMicro: 0, status: i.failed ? "failed" : "ok" };
  }
  const price = priceFor(i.provider, i.model);
  const cost = price && i.usage ? costMicro(price, i.usage) : null;
  if (!i.usage || !price || cost === null) {
    if (i.failed && !i.usage) return { ...base, inputTokens: null, outputTokens: null, cachedTokens: null, priceInMicroPerM: price?.inMicroPerM ?? null, priceOutMicroPerM: price?.outMicroPerM ?? null, costMicro: 0, status: "failed" };
    const u = i.usage;
    return {
      ...base,
      inputTokens: u && Number.isFinite(u.inputTokens) ? Math.max(0, Math.floor(u.inputTokens)) : null,
      outputTokens: u && Number.isFinite(u.outputTokens) ? Math.max(0, Math.floor(u.outputTokens)) : null,
      cachedTokens: u && Number.isFinite(u.cachedTokens) ? Math.max(0, Math.floor(u.cachedTokens)) : null,
      priceInMicroPerM: price?.inMicroPerM ?? null,
      priceOutMicroPerM: price?.outMicroPerM ?? null,
      costMicro: null,
      status: "unmeasured",
    };
  }
  return {
    ...base,
    inputTokens: Math.max(0, Math.floor(i.usage.inputTokens)),
    outputTokens: Math.max(0, Math.floor(i.usage.outputTokens)),
    cachedTokens: Math.min(Math.max(0, Math.floor(i.usage.inputTokens)), Math.max(0, Math.floor(i.usage.cachedTokens))),
    priceInMicroPerM: price.inMicroPerM,
    priceOutMicroPerM: price.outMicroPerM,
    costMicro: cost,
    status: i.failed ? "failed" : "ok",
  };
}

export interface LedgerSink {
  insert(row: LedgerRow): Promise<void>;
  /** Durable fallback when the insert fails (R-27): must not throw for transient reasons. */
  spool(row: LedgerRow): Promise<void>;
}

/** Records one call. NEVER throws (a ledger problem must not break a chat answer). Returns where the row went. */
let sinkOverride: LedgerSink | null = null;
/** Test seam only: replaces the database sink (null restores it). */
export function __setLedgerSink(s: LedgerSink | null): void {
  sinkOverride = s;
}
export async function recordUsage(i: UsageInput, sink: LedgerSink = sinkOverride ?? defaultSink): Promise<"db" | "spool" | "lost"> {
  let row: LedgerRow;
  try {
    row = buildLedgerRow(i);
  } catch (e) {
    console.error("[ai-ledger] could not build a row", (e as Error).name);
    return "lost";
  }
  try {
    await sink.insert(row);
    return "db";
  } catch (e) {
    console.error(`[ai-ledger] insert failed (${(e as Error).name}); spooling a counts-only row`);
  }
  try {
    await sink.spool(row);
    return "spool";
  } catch {
    // Last resort: a structured counts-only line a log shipper can recover. Never any content or key.
    console.error("[ai-ledger] SPOOL_FAILED " + JSON.stringify({ t: row.tenantId, f: row.feature, p: row.provider, m: row.model, i: row.inputTokens, o: row.outputTokens, c: row.costMicro, s: row.status }));
    return "lost";
  }
}

const SPOOL_KEY = "ai:ledger:spool";
export const defaultSink: LedgerSink = {
  async insert(row) {
    const { withTenantContext } = await import("@/lib/auth-db");
    await withTenantContext(row.tenantId, (tx) => tx.aiUsageEvent.create({ data: row }));
  },
  async spool(row) {
    const { Redis } = await import("@upstash/redis");
    const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
    await r.rpush(SPOOL_KEY, JSON.stringify(row));
  },
};

/** Daily job: moves spooled rows into the table. Returns how many were written. */
export async function drainSpool(max = 500): Promise<number> {
  const { Redis } = await import("@upstash/redis");
  const r = new Redis({ url: process.env.UPSTASH_REDIS_REST_URL!, token: process.env.UPSTASH_REDIS_REST_TOKEN! });
  let n = 0;
  for (; n < max; n++) {
    const raw = await r.lpop<string | LedgerRow>(SPOOL_KEY);
    if (!raw) break;
    const row = (typeof raw === "string" ? JSON.parse(raw) : raw) as LedgerRow;
    try {
      await defaultSink.insert(row);
    } catch {
      await r.rpush(SPOOL_KEY, JSON.stringify(row)); // keep it for the next run
      break;
    }
  }
  return n;
}

/** Daily reconcile (R-17): an unmeasured row older than `olderThanMs` keeps its reservation as the final charge. */
export async function reconcileUnmeasured(olderThanMs = 24 * 3600_000, now = new Date()): Promise<number> {
  const { withPlatformContext } = await import("@/lib/auth-db");
  const cutoff = new Date(now.getTime() - olderThanMs);
  return withPlatformContext(async (tx) => {
    const r = await tx.aiUsageEvent.updateMany({ where: { status: "unmeasured", reconciledAt: null, createdAt: { lt: cutoff } }, data: { reconciledAt: now } });
    return r.count;
  });
}

/** Retention (R-21): detail rows older than 13 months are rolled into AiUsageMonthly, then deleted. Totals are preserved. */
export async function rollupOldEvents(now = new Date()): Promise<{ rolled: number }> {
  const { withPlatformContext } = await import("@/lib/auth-db");
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 13, 1));
  return withPlatformContext(async (tx) => {
    await tx.$executeRaw`
      INSERT INTO "AiUsageMonthly" ("id","tenantId","month","feature","provider","keySource","calls","inputTokens","outputTokens","costMicro","unmeasured")
      SELECT gen_random_uuid()::text, s."tenantId", s."month", s."feature", s."provider", s."keySource", s."calls", s."inTok", s."outTok", s."cost", s."unm"
      FROM (
        SELECT "tenantId", to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM') AS "month", "feature", "provider", "keySource",
               COUNT(*)::int AS "calls", COALESCE(SUM("inputTokens"),0)::bigint AS "inTok", COALESCE(SUM("outputTokens"),0)::bigint AS "outTok",
               COALESCE(SUM(CASE WHEN "status"='unmeasured' THEN "reservedMicro" ELSE COALESCE("costMicro",0) END),0)::bigint AS "cost",
               (COUNT(*) FILTER (WHERE "status"='unmeasured'))::int AS "unm"
        FROM "AiUsageEvent" WHERE "createdAt" < ${cutoff}
        GROUP BY "tenantId", to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM'), "feature", "provider", "keySource"
      ) s
      ON CONFLICT ("tenantId","month","feature","provider","keySource") DO UPDATE SET
        "calls" = "AiUsageMonthly"."calls" + EXCLUDED."calls", "inputTokens" = "AiUsageMonthly"."inputTokens" + EXCLUDED."inputTokens",
        "outputTokens" = "AiUsageMonthly"."outputTokens" + EXCLUDED."outputTokens", "costMicro" = "AiUsageMonthly"."costMicro" + EXCLUDED."costMicro",
        "unmeasured" = "AiUsageMonthly"."unmeasured" + EXCLUDED."unmeasured"`;
    const del = await tx.aiUsageEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
    return { rolled: del.count };
  });
}

export interface UsageTotals {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicro: number;
  unmeasuredCalls: number;
}
/** F-3002: answered messages = distinct messageId among the chat/tools rows; a row without a messageId counts as its own message. Pure. */
export function countAnsweredMessages(rows: ReadonlyArray<{ messageId?: string | null }>): number {
  const ids = new Set<string>();
  let loose = 0;
  for (const r of rows) {
    if (r.messageId) ids.add(r.messageId);
    else loose++;
  }
  return ids.size + loose;
}
const zero = (): UsageTotals => ({ calls: 0, inputTokens: 0, outputTokens: 0, costMicro: 0, unmeasuredCalls: 0 });

/** Sum of a row set: unmeasured rows count as calls (shown separately) and add their reservation to cost only via `reservedMicro`. */
export function totalsOf(rows: Array<Pick<LedgerRow, "inputTokens" | "outputTokens" | "costMicro"> & { status: string }>): UsageTotals {
  const t = zero();
  for (const r of rows) {
    t.calls++;
    t.inputTokens += r.inputTokens ?? 0;
    t.outputTokens += r.outputTokens ?? 0;
    if (r.status === "unmeasured") t.unmeasuredCalls++;
    else t.costMicro += r.costMicro ?? 0;
  }
  return t;
}

export interface UsageSummary {
  today: UsageTotals;
  week: UsageTotals;
  month: UsageTotals;
  /** Answered chat messages (chat/tools rows), for message limits. */
  messages: { today: number; week: number; month: number };
  trend: Array<{ day: string; calls: number; costMicro: number }>;
  recent: Array<{ at: string; feature: string; provider: string; model: string; inputTokens: number | null; outputTokens: number | null; costMicro: number | null; status: string }>;
  priceTableUpdated: string;
}

/** Company usage view from the ledger (R-32). Demo-source rows are excluded from company views. */
export async function getUsageSummary(tenantId: string, tz: string, now = new Date()): Promise<UsageSummary> {
  const { withTenantContext } = await import("@/lib/auth-db");
  const { tzDayKey, tzMonthKey, weekStartUtc } = await import("./windows");
  const { PRICE_TABLE_UPDATED } = await import("./prices");
  const since = new Date(now.getTime() - 35 * 864e5);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.aiUsageEvent.findMany({
      where: { tenantId, createdAt: { gte: since }, keySource: { not: "demo" } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, feature: true, provider: true, model: true, inputTokens: true, outputTokens: true, costMicro: true, status: true, messageId: true },
      take: 20000,
    }),
  );
  const day = tzDayKey(now, tz);
  const month = tzMonthKey(now, tz);
  const wk = weekStartUtc(now).getTime();
  const trendMap = new Map<string, { calls: number; costMicro: number }>();
  for (let d = 29; d >= 0; d--) trendMap.set(tzDayKey(new Date(now.getTime() - d * 864e5), tz), { calls: 0, costMicro: 0 });
  for (const r of rows) {
    const t = trendMap.get(tzDayKey(r.createdAt, tz));
    if (t) {
      t.calls++;
      t.costMicro += r.status === "unmeasured" ? 0 : (r.costMicro ?? 0);
    }
  }
  return {
    today: totalsOf(rows.filter((r) => tzDayKey(r.createdAt, tz) === day)),
    week: totalsOf(rows.filter((r) => r.createdAt.getTime() >= wk)),
    month: totalsOf(rows.filter((r) => tzMonthKey(r.createdAt, tz) === month)),
    messages: (() => {
      // F-3002: one answered message can write several rows (one per provider step, e.g. tool calls); the limit counts messages, so distinct messageId.
      const m = rows.filter((r) => (r.feature === "chat" || r.feature === "tools") && r.status !== "failed");
      const count = (xs: typeof m) => countAnsweredMessages(xs);
      return { today: count(m.filter((r) => tzDayKey(r.createdAt, tz) === day)), week: count(m.filter((r) => r.createdAt.getTime() >= wk)), month: count(m.filter((r) => tzMonthKey(r.createdAt, tz) === month)) };
    })(),
    trend: [...trendMap].map(([d, v]) => ({ day: d, ...v })),
    recent: rows.slice(0, 20).map((r) => ({ at: r.createdAt.toISOString(), feature: r.feature, provider: r.provider, model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens, costMicro: r.costMicro, status: r.status })),
    priceTableUpdated: PRICE_TABLE_UPDATED,
  };
}
