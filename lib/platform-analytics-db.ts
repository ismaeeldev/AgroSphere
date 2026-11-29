import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { guardAdapterPools } from "@/lib/db/pool-errors";
import { orderCountPredicate, revenueAmountPredicate, revenueNetExpr } from "@/lib/finance/queries";
import {
  MAX_TREND_MONTHS,
  LEADERBOARD_LIMIT,
  classifyPlanChange,
  windowDays,
  windowStart,
  type AnalyticsWindow,
  type LeaderboardMetric,
} from "@/lib/platform-analytics/shared";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { isPartialBucket } from "@/lib/platform-analytics/kpis";

// BYPASSRLS — use ONLY for narrow, audited cross-tenant aggregate reads, per SRS 0.7. Every
// query here MUST be logged to AuditLog. Never expose individual tenant-scoped row contents
// (e.g. raw Order rows) through this client — aggregate/count/sum only.
//
// This is a SEPARATE Prisma client instance from lib/prisma.ts, connected as
// platform_analytics_role (BYPASSRLS), per Module 2.6's RLS migration. SRS 0.7 states this role
// is reserved for the narrow set of queries backing SRS 2.4.1/2.4.2 (Module 13's cross-tenant
// platform analytics) — Module 5.3 extended that sanctioned-use list by exactly one
// case: SRS 2.2.2's tenant-list order-volume column. Module 13.2 (below) is the SRS 2.4.1/2.4.2 use.
//
// SANCTIONED IMPORTERS (closed set, updated in the 16.1 sweep): lib/order-volume.ts (5.3); Module 13.2 aggregate consumers lib/platform-analytics/dashboard.ts, lib/platform-analytics/snapshot.ts (getPgvectorSize) and lib/platform-settings/route-handlers.ts (getDormantTenantCount, owner-only); and this file's own functions. All use this one client; no other elevated connection may exist.
// Module 13.5 (third consumer, read-only SELECTs only): lib/audit/platform-audit-log.ts and lib/audit/platform-audit-lookups.ts (platform_owner-only cross-tenant audit view).
// Never import this client anywhere else in the codebase — grep for "platform-analytics-db" before adding a new import.
const connectionString = (() => {
  const url = new URL(process.env.DATABASE_URL!);
  url.username = "platform_analytics_role";
  url.password = process.env.PLATFORM_ANALYTICS_DB_PASSWORD!;
  return url.toString();
})();

const adapter = guardAdapterPools(new PrismaNeon({ connectionString }));

const globalForAnalytics = globalThis as unknown as { platformAnalyticsDb: PrismaClient };

const platformAnalyticsDb =
  globalForAnalytics.platformAnalyticsDb ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForAnalytics.platformAnalyticsDb = platformAnalyticsDb;

export { platformAnalyticsDb };

// ============================================================================================
// Module 13.2 (SRS 2.4.1 / 2.4.2) - cross-tenant platform analytics. Every function below is a READ-ONLY aggregate (one SQL statement
// each, GROUP BY / FILTER, never a per-tenant loop) issued through the SAME platformAnalyticsDb client above - no second BYPASSRLS
// client or role exists. Each call writes exactly ONE AuditLog row (AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY) through the standard
// platform context, NEVER through this client: no INSERT/UPDATE/DELETE is ever issued via platformAnalyticsDb (static test enforces it).
//
// Money: Order.total / refundedAmount are Decimal major units PER ORDER CURRENCY; each row is converted to integer minor units with
// round(x * 100) before summing, so totals are exact integers. The schema has no FX table, so amounts are NEVER converted or mixed:
// GMV is reported per currency, and the revenue leaderboard ranks within ONE currency (default USD).
// GMV / revenue / order counts use the Finance revenue predicate (lib/finance/queries.ts) net of refunds and exclude Tenant.isDemo.
// AI usage/cost deliberately does NOT exclude demo tenants (demo traffic is real vendor spend; PROJECT-STATE asymmetric rule).
// Windows are rolling UTC (now - N days, inclusive lower bound); trend buckets are UTC calendar days (months for all-time).
// ============================================================================================

async function auditAnalyticsQuery(fn: string, metadata: Record<string, unknown> = {}): Promise<void> {
  await withPlatformContext(async (tx) => {
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorNameSnapshot: `system:${fn}`,
        tenantId: null,
        action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY,
        targetType: "PlatformAnalytics",
        targetId: null,
        metadata: { fn, ...metadata },
      },
    });
  });
}

const DAY = 86_400_000;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
// GMV = finance net revenue (total - refunded - disputed amount when a dispute was LOST), so the two screens agree.
const NET_MINOR = Prisma.sql`round(${revenueNetExpr} * 100)`;

export interface TenantStatusCounts { active: number; pending: number; suspended: number; other: number; total: number }
/** Non-demo, non-deleted tenants grouped by status. */
export async function getTenantStatusCounts(): Promise<TenantStatusCounts> {
  const rows = await platformAnalyticsDb.$queryRaw<{ status: string; n: number }[]>`
    SELECT t."status"::text AS status, count(*)::int AS n FROM "Tenant" t
    WHERE t."isDemo" = false AND t."deletedAt" IS NULL GROUP BY t."status"`;
  const out: TenantStatusCounts = { active: 0, pending: 0, suspended: 0, other: 0, total: 0 };
  for (const r of rows) {
    if (r.status === "active" || r.status === "pending" || r.status === "suspended") out[r.status] = r.n;
    else out.other += r.n;
    out.total += r.n;
  }
  await auditAnalyticsQuery("getTenantStatusCounts");
  return out;
}

export interface PlanTierCounts { startup: number; standard: number; business: number }
/** Paying-population tier distribution: non-demo, non-deleted tenants that are active or suspended (pending/rejected have no subscription). */
export async function getPlanTierDistribution(): Promise<PlanTierCounts> {
  const rows = await platformAnalyticsDb.$queryRaw<{ plan: keyof PlanTierCounts; n: number }[]>`
    SELECT t."plan"::text AS plan, count(*)::int AS n FROM "Tenant" t
    WHERE t."isDemo" = false AND t."deletedAt" IS NULL AND t."status" IN ('active', 'suspended') GROUP BY t."plan"`;
  const out: PlanTierCounts = { startup: 0, standard: 0, business: 0 };
  for (const r of rows) if (r.plan in out) out[r.plan] = r.n;
  await auditAnalyticsQuery("getPlanTierDistribution");
  return out;
}

export interface CurrencyGmv { currency: string; currentMinor: number; priorMinor: number; lifetimeMinor: number }
/** GMV (net of refunds, revenue statuses, non-demo): trailing 30d, the 30d before it, and lifetime - per currency. */
export async function getPlatformGmv(now: Date = new Date()): Promise<CurrencyGmv[]> {
  const cur = new Date(now.getTime() - 30 * DAY);
  const prior = new Date(now.getTime() - 60 * DAY);
  const rows = await platformAnalyticsDb.$queryRaw<{ currency: string; cur: bigint; prior: bigint; life: bigint }[]>`
    SELECT o."currency" AS currency,
           COALESCE(sum(${NET_MINOR}) FILTER (WHERE o."createdAt" >= ${cur}::timestamp AND o."createdAt" <= ${now}::timestamp), 0)::bigint AS cur,
           COALESCE(sum(${NET_MINOR}) FILTER (WHERE o."createdAt" >= ${prior}::timestamp AND o."createdAt" < ${cur}::timestamp), 0)::bigint AS prior,
           COALESCE(sum(${NET_MINOR}), 0)::bigint AS life
    FROM "Order" o JOIN "Tenant" t ON t."id" = o."tenantId"
    WHERE t."isDemo" = false AND ${revenueAmountPredicate}
    GROUP BY o."currency" ORDER BY life DESC, o."currency"`;
  await auditAnalyticsQuery("getPlatformGmv");
  return rows.map((r) => ({ currency: r.currency, currentMinor: num(r.cur), priorMinor: num(r.prior), lifetimeMinor: num(r.life) }));
}

export interface AiUsageSummary {
  windowDays: number;
  businessTenants: number;
  chatMessages: number;
  diagnoses: number;
  spend: { vendor: string; amount: number }[];
}
/** AI usage + recorded cost over the trailing 30 days, BUSINESS-tier, non-deleted tenants only (current plan; the tenant count and the usage/spend figures use the same population), demo tenants included. */
export async function getAiUsageSummary(now: Date = new Date()): Promise<AiUsageSummary> {
  const since = new Date(now.getTime() - 30 * DAY);
  const sinceDay = since.toISOString().slice(0, 10);
  const [a] = await platformAnalyticsDb.$queryRaw<{ biz: number; chat: number; diag: number }[]>`
    SELECT (SELECT count(*)::int FROM "Tenant" WHERE "plan" = 'business' AND "deletedAt" IS NULL) AS biz,
           (SELECT count(*)::int FROM "ChatMessage" cm JOIN "ChatSession" cs ON cs."id" = cm."chatSessionId" JOIN "Tenant" t ON t."id" = cs."tenantId"
             WHERE t."plan" = 'business' AND t."deletedAt" IS NULL AND cm."role" = 'user' AND cm."isSyntheticCheck" = false AND cm."createdAt" >= ${since}::timestamp AND cm."createdAt" <= ${now}::timestamp) AS chat,
           (SELECT count(*)::int FROM "DiagnosisRequest" d JOIN "Tenant" t ON t."id" = d."tenantId"
             WHERE t."plan" = 'business' AND t."deletedAt" IS NULL AND d."isSyntheticCheck" = false AND d."createdAt" >= ${since}::timestamp AND d."createdAt" <= ${now}::timestamp) AS diag`;
  const spend = await platformAnalyticsDb.$queryRaw<{ vendor: string; amount: string }[]>`
    SELECT s."vendor", COALESCE(sum(s."amount"), 0)::text AS amount FROM "AiSpendDaily" s JOIN "Tenant" t ON t."id" = s."tenantId"
    WHERE t."plan" = 'business' AND t."deletedAt" IS NULL AND s."day" >= ${sinceDay}::date GROUP BY s."vendor" ORDER BY s."vendor"`;
  await auditAnalyticsQuery("getAiUsageSummary");
  return { windowDays: 30, businessTenants: num(a?.biz), chatMessages: num(a?.chat), diagnoses: num(a?.diag), spend: spend.map((r) => ({ vendor: r.vendor, amount: Number(r.amount) })) };
}

export interface PgvectorSize { totalBytes: number; tableBytes: number; indexBytes: number; approxRows: number }
/** DocumentChunk (the pgvector table) size from catalog functions: no table scan, constant cost regardless of row count. */
export async function getPgvectorSize(): Promise<PgvectorSize> {
  const [r] = await platformAnalyticsDb.$queryRaw<{ total: bigint; tbl: bigint; idx: bigint; rows: bigint }[]>`
    SELECT pg_total_relation_size('"DocumentChunk"'::regclass)::bigint AS total,
           pg_relation_size('"DocumentChunk"'::regclass)::bigint AS tbl,
           pg_indexes_size('"DocumentChunk"'::regclass)::bigint AS idx,
           GREATEST((SELECT reltuples FROM pg_class WHERE oid = '"DocumentChunk"'::regclass), 0)::bigint AS rows`;
  await auditAnalyticsQuery("getPgvectorSize");
  return { totalBytes: num(r?.total), tableBytes: num(r?.tbl), indexBytes: num(r?.idx), approxRows: num(r?.rows) };
}

export interface TrendPoint { bucket: string; signups: number; upgrades: number; downgrades: number; churn: number; /** true for the newest bucket while it is still running (label it "so far") */ partial: boolean }
export interface TrendResult { unit: "day" | "month"; points: TrendPoint[] }
/**
 * Signups / plan upgrades / plan downgrades / churn per UTC bucket (day for 7/30/90, month for all-time, max 60 months).
 *  signup    = Tenant.createdAt in bucket (non-demo; deleted tenants INCLUDED so history never shrinks).
 *  up/down   = AuditLog tenant_edited rows whose metadata.changes has {field:"plan", before, after}; classified by tier rank
 *              (startup < standard < business); events of demo tenants excluded.
 *  churn     = one event per tenant at churnedAt = COALESCE(deletedAt, suspendedAt) for tenants soft-deleted, or currently
 *              suspended/cancelled. A restored/reactivated tenant is not churn. Historical churn is counted in the bucket it happened.
 * Bucket boundaries are [start, start + 1 unit) in UTC.
 */
export async function getSignupTrend(window: AnalyticsWindow, now: Date = new Date()): Promise<TrendResult> {
  let unit: "day" | "month" = "day";
  let first: Date;
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const days = windowDays(window);
  if (days !== null) {
    first = new Date(todayStart.getTime() - (days - 1) * DAY);
  } else {
    unit = "month";
    const [m] = await platformAnalyticsDb.$queryRaw<{ first: Date | null }[]>`SELECT min("createdAt") AS first FROM "Tenant" WHERE "isDemo" = false`;
    const f = m?.first ?? now;
    const thisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const earliest = new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() - (MAX_TREND_MONTHS - 1), 1));
    first = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1));
    if (first < earliest) first = earliest;
  }
  const unitSql = Prisma.raw(unit === "day" ? "'day'" : "'month'");
  const step = Prisma.raw(unit === "day" ? "interval '1 day'" : "interval '1 month'");
  const endExclusive = unit === "day" ? new Date(todayStart.getTime() + DAY) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const rows = await platformAnalyticsDb.$queryRaw<{ bucket: Date; signups: number; changes: unknown; churn: number }[]>`
    WITH b AS (SELECT g AS bucket FROM generate_series(${first}::timestamp, ${endExclusive}::timestamp - ${step}, ${step}) g),
    su AS (SELECT date_trunc(${unitSql}, t."createdAt") AS bucket, count(*)::int AS n FROM "Tenant" t
           WHERE t."isDemo" = false AND t."createdAt" >= ${first}::timestamp AND t."createdAt" < ${endExclusive}::timestamp GROUP BY 1),
    ch AS (SELECT date_trunc(${unitSql}, x."churnedAt") AS bucket, count(*)::int AS n FROM (
             SELECT COALESCE(t."deletedAt", t."suspendedAt") AS "churnedAt" FROM "Tenant" t
             WHERE t."isDemo" = false AND (t."deletedAt" IS NOT NULL OR (t."status" IN ('suspended', 'cancelled') AND t."suspendedAt" IS NOT NULL))) x
           WHERE x."churnedAt" >= ${first}::timestamp AND x."churnedAt" < ${endExclusive}::timestamp GROUP BY 1),
    pc AS (SELECT date_trunc(${unitSql}, a."createdAt") AS bucket,
                  jsonb_agg(jsonb_build_object('before', e->>'before', 'after', e->>'after')) AS changes
           FROM "AuditLog" a JOIN "Tenant" t ON t."id" = a."targetId" AND t."isDemo" = false,
                LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a."metadata"->'changes') = 'array' THEN a."metadata"->'changes' ELSE '[]'::jsonb END) e
           WHERE a."action" = 'tenant_edited' AND e->>'field' = 'plan'
             AND a."createdAt" >= ${first}::timestamp AND a."createdAt" < ${endExclusive}::timestamp GROUP BY 1)
    SELECT b.bucket, COALESCE(su.n, 0) AS signups, pc.changes AS changes, COALESCE(ch.n, 0) AS churn
    FROM b LEFT JOIN su ON su.bucket = b.bucket LEFT JOIN ch ON ch.bucket = b.bucket LEFT JOIN pc ON pc.bucket = b.bucket
    ORDER BY b.bucket`;
  await auditAnalyticsQuery("getSignupTrend", { window });
  const points = rows.map((r) => {
    let up = 0, down = 0;
    if (Array.isArray(r.changes)) {
      for (const c of r.changes as { before?: string; after?: string }[]) {
        const k = classifyPlanChange(c.before, c.after);
        if (k === "upgrade") up++; else if (k === "downgrade") down++;
      }
    }
    return { bucket: r.bucket.toISOString().slice(0, 10), signups: num(r.signups), upgrades: up, downgrades: down, churn: num(r.churn), partial: isPartialBucket(r.bucket, unit, now) };
  });
  return { unit, points };
}

/**
 * Dormant tenants: status active (approved), stripeOnboardingComplete, not demo/deleted, created at least `windowDays` ago (a tenant
 * younger than the window cannot yet be judged), AND (fewer than `threshold` orders in the trailing window OR zero dashboard logins).
 * Orders counted = any order created in the window except pending / payment_failed / cancelled (an abandoned checkout is not trade).
 * Dashboard login proxy: a non-impersonation Session of a tenant staff-role (any non-customer tenant role) user created inside the window.
 * Session has no createdAt column, so last activity is derived as expires - the row's own idleTimeoutSeconds (30 d for legacy rows with NULL; DEC-3 per-session policy); a session deleted
 * by logout no longer counts - a documented, conservative-toward-flagging limitation. threshold/window come from PlatformSettings.
 */
function dormantSql(selectList: Prisma.Sql, threshold: number, windowDaysN: number, now: Date): Prisma.Sql {
  const cutoff = new Date(now.getTime() - windowDaysN * DAY);
  // DEC-3: last activity = expires - the session's OWN idle window (Session.idleTimeoutSeconds; NULL = legacy 30-day rows), no longer a fixed 30 d.
  return Prisma.sql`
    WITH oc AS (SELECT o."tenantId", count(*)::int AS n FROM "Order" o
                WHERE o."createdAt" >= ${cutoff}::timestamp AND o."createdAt" <= ${now}::timestamp AND o."status" NOT IN ('pending', 'payment_failed', 'cancelled')
                GROUP BY o."tenantId"),
         lg AS (SELECT DISTINCT u."tenantId" FROM "Session" s JOIN "User" u ON u."id" = s."userId"
                WHERE s."isImpersonation" = false AND (s."expires" - COALESCE(s."idleTimeoutSeconds", 2592000) * interval '1 second') >= ${cutoff}::timestamp
                  AND u."roles" && ARRAY['tenant_owner', 'tenant_admin', 'order_manager', 'finance_manager', 'product_manager', 'content_manager', 'field_officer']::"Role"[])
    SELECT ${selectList} FROM "Tenant" t
    LEFT JOIN oc ON oc."tenantId" = t."id" LEFT JOIN lg ON lg."tenantId" = t."id"
    WHERE t."status" = 'active' AND t."stripeOnboardingComplete" = true AND t."isDemo" = false AND t."deletedAt" IS NULL
      AND t."createdAt" <= ${cutoff}::timestamp
      AND (COALESCE(oc.n, 0) < ${threshold}::int OR lg."tenantId" IS NULL)`;
}

export async function getDormantTenantCount(threshold: number, windowDaysN: number, now: Date = new Date()): Promise<number> {
  const [r] = await platformAnalyticsDb.$queryRaw<{ n: number }[]>(dormantSql(Prisma.sql`count(*)::int AS n`, threshold, windowDaysN, now));
  await auditAnalyticsQuery("getDormantTenantCount", { threshold, windowDays: windowDaysN });
  return num(r?.n);
}

/**
 * The SAME dormant population as getDormantTenantCount (one shared SQL body, so the tile count and the filtered tenant list cannot
 * drift), returned as tenant ids (capped) so /super-admin/tenants?filter=dormant can filter its existing list. Ids only: no per-tenant
 * metrics leave the BYPASSRLS client.
 */
export async function getDormantTenantIds(threshold: number, windowDaysN: number, now: Date = new Date()): Promise<string[]> {
  const rows = await platformAnalyticsDb.$queryRaw<{ id: string }[]>(dormantSql(Prisma.sql`t."id" AS id`, threshold, windowDaysN, now));
  await auditAnalyticsQuery("getDormantTenantIds", { threshold, windowDays: windowDaysN });
  return rows.slice(0, 5000).map((r) => r.id);
}

export interface LeaderboardRow { rank: number; tenantId: string; name: string; subdomain: string; plan: string; isDemo: boolean; value: number; currency: string | null }
/**
 * Top tenants by revenue (net minor units, ONE currency), paid-order volume, or AI usage (chat user messages + diagnosis requests).
 * One SQL statement; the LIMIT is applied inside the aggregate (after the demo/deleted filters) and ties break on tenant id so the
 * order is deterministic. revenue/orders exclude demo tenants; ai includes them (flagged isDemo) and all tiers.
 */
export async function getLeaderboard(metric: LeaderboardMetric, window: AnalyticsWindow, opts: { now?: Date; currency?: string; limit?: number } = {}): Promise<LeaderboardRow[]> {
  const now = opts.now ?? new Date();
  const currency = (opts.currency ?? "USD").toUpperCase();
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? LEADERBOARD_LIMIT), 1), 50);
  const lower = windowStart(window, now);
  const oWin = lower ? Prisma.sql`AND o."createdAt" >= ${lower}::timestamp AND o."createdAt" <= ${now}::timestamp` : Prisma.sql`AND o."createdAt" <= ${now}::timestamp`;
  let rows: { id: string; name: string; subdomain: string; plan: string; isDemo: boolean; value: bigint | number }[];
  if (metric === "ai") {
    const cWin = lower ? Prisma.sql`AND cm."createdAt" >= ${lower}::timestamp AND cm."createdAt" <= ${now}::timestamp` : Prisma.sql`AND cm."createdAt" <= ${now}::timestamp`;
    const dWin = lower ? Prisma.sql`AND d."createdAt" >= ${lower}::timestamp AND d."createdAt" <= ${now}::timestamp` : Prisma.sql`AND d."createdAt" <= ${now}::timestamp`;
    rows = await platformAnalyticsDb.$queryRaw`
      WITH m AS (SELECT cs."tenantId", count(*)::int AS n FROM "ChatMessage" cm JOIN "ChatSession" cs ON cs."id" = cm."chatSessionId"
                 WHERE cm."role" = 'user' AND cm."isSyntheticCheck" = false ${cWin} GROUP BY cs."tenantId"),
           dd AS (SELECT d."tenantId", count(*)::int AS n FROM "DiagnosisRequest" d WHERE d."isSyntheticCheck" = false ${dWin} GROUP BY d."tenantId")
      SELECT t."id", t."name", t."subdomain", t."plan"::text AS plan, t."isDemo", (COALESCE(m.n, 0) + COALESCE(dd.n, 0))::int AS value
      FROM "Tenant" t LEFT JOIN m ON m."tenantId" = t."id" LEFT JOIN dd ON dd."tenantId" = t."id"
      WHERE t."deletedAt" IS NULL AND (COALESCE(m.n, 0) + COALESCE(dd.n, 0)) > 0
      ORDER BY value DESC, t."id" LIMIT ${limit}`;
  } else {
    const agg = metric === "revenue" ? Prisma.sql`COALESCE(sum(${NET_MINOR}), 0)::bigint` : Prisma.sql`count(*)::bigint`;
    // C-01: revenue sums the money-bearing predicate (same as GMV: includes lost disputes net of the withdrawn amount); the order count uses the Finance order-count predicate.
    const pred = metric === "revenue" ? revenueAmountPredicate : orderCountPredicate;
    const cur = metric === "revenue" ? Prisma.sql`AND o."currency" = ${currency}` : Prisma.empty;
    rows = await platformAnalyticsDb.$queryRaw`
      SELECT t."id", t."name", t."subdomain", t."plan"::text AS plan, t."isDemo", ${agg} AS value
      FROM "Order" o JOIN "Tenant" t ON t."id" = o."tenantId"
      WHERE t."isDemo" = false AND t."deletedAt" IS NULL AND ${pred} ${cur} ${oWin}
      GROUP BY t."id" ORDER BY value DESC, t."id" LIMIT ${limit}`;
  }
  await auditAnalyticsQuery("getLeaderboard", { metric, window });
  return rows.map((r, i) => ({ rank: i + 1, tenantId: r.id, name: r.name, subdomain: r.subdomain, plan: r.plan, isDemo: r.isDemo, value: num(r.value), currency: metric === "revenue" ? currency : null }));
}

export interface CohortRetentionRow { cohort: string; size: number; stillActive: number; retainedPct: number }
/**
 * Logo cohort retention: for each UTC signup month (non-demo, last `months` months, oldest first) the share of tenants that are still
 * trading today (not soft-deleted, status active or pending-approval excluded: only active counts). Pending/rejected signups stay in the
 * cohort size so an unapproved application reads as not retained.
 */
export async function getCohortRetention(months = 12, now: Date = new Date()): Promise<CohortRetentionRow[]> {
  const n = Math.min(Math.max(Math.trunc(months), 1), MAX_TREND_MONTHS);
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1), 1));
  const rows = await platformAnalyticsDb.$queryRaw<{ cohort: Date; size: number; active: number }[]>`
    SELECT date_trunc('month', t."createdAt") AS cohort, count(*)::int AS size,
           (count(*) FILTER (WHERE t."status" = 'active' AND t."deletedAt" IS NULL))::int AS active
    FROM "Tenant" t WHERE t."isDemo" = false AND t."createdAt" >= ${first}::timestamp GROUP BY 1 ORDER BY 1`;
  await auditAnalyticsQuery("getCohortRetention", { months: n });
  return rows.map((r) => ({ cohort: r.cohort.toISOString().slice(0, 7), size: num(r.size), stillActive: num(r.active), retainedPct: r.size > 0 ? Math.round((num(r.active) / num(r.size)) * 1000) / 10 : 0 }));
}
