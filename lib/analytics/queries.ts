import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { SPEND_STATUSES } from "@/lib/customers/shared";
import { revenuePredicate } from "@/lib/finance/queries";
import { localYmd, zonedMidnightUtc } from "@/lib/tz";
import { getTenantTimezone } from "@/lib/tenant-timezone";

// Module 12.6 (SRS 3.13.1) - Advanced Analytics reads. EVERY query runs inside withTenantContext
// (RLS) AND carries an explicit tenantId predicate; no BYPASSRLS connection. All aggregation is in SQL.
//   "active/purchasing" = Module 9.4's definition: an order in SPEND_STATUSES (payment_confirmed /
//   processing / shipped / delivered), money netted of Order.refundedAmount. Customers = Module 9.4's
//   `roles <@ ARRAY['customer']`. Months are TENANT-LOCAL calendar months (Tenant.timezone, DST-safe;
//   UTC when unset): window bounds via zonedMidnightUtc, SQL bucketing via AT TIME ZONE.

export const COHORT_MAX_COHORTS = 12;
export const COHORT_MAX_COLUMNS = 12;
export const TREND_MONTHS = 6;
export const TREND_TOP_N = 5;

// Same definition as 9.4 (lib/customers/queries.ts): an erased user has roles=[] which <@ alone would match.
const CUSTOMER_ONLY = Prisma.sql`(u.roles <@ ARRAY['customer']::"Role"[] AND 'customer' = ANY(u.roles))`;
const SPEND = Prisma.sql`o.status = ANY(CAST(${[...SPEND_STATUSES]} AS "OrderStatus"[]))`;

export function monthStartUtc(d: Date, offsetMonths = 0): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths, 1));
}

/** First instant of the tenant-local month `offsetMonths` away from the month containing `d`. */
export function monthStartZoned(d: Date, offsetMonths: number, tz: string): Date {
  const { y, m } = localYmd(d, tz);
  return zonedMidnightUtc(y, m + offsetMonths, 1, tz);
}

/** YYYY-MM of the tenant-local month `offsetMonths` away from `d`. */
export function monthKeyZoned(d: Date, offsetMonths: number, tz: string): string {
  const { y, m } = localYmd(d, tz);
  const t = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  return t.toISOString().slice(0, 7);
}

export interface CohortRow {
  cohort: string; // YYYY-MM
  size: number;
  /** index k = months since signup (0..11), percent 0..100 with one decimal; null = month not reached yet */
  cells: (number | null)[];
  counts: (number | null)[];
}

/** Pure: build the table from raw SQL rows (unit-testable). */
export function buildCohortTable(
  sizes: { cohort: string; size: number }[],
  active: { cohort: string; k: number; n: number }[],
  now: Date,
  tz: string = "UTC",
): CohortRow[] {
  const byKey = new Map(active.map((a) => [`${a.cohort}|${a.k}`, a.n]));
  const nowLocal = localYmd(now, tz);
  return sizes
    .map((s) => {
      const [y, m] = s.cohort.split("-").map(Number);
      const elapsed = (nowLocal.y - y) * 12 + (nowLocal.m - m);
      const cols = Math.min(COHORT_MAX_COLUMNS, elapsed + 1);
      const counts: (number | null)[] = [];
      const cells: (number | null)[] = [];
      for (let k = 0; k < COHORT_MAX_COLUMNS; k++) {
        if (k >= cols || s.size === 0) {
          counts.push(null);
          cells.push(null);
        } else {
          const n = Math.min(byKey.get(`${s.cohort}|${k}`) ?? 0, s.size);
          counts.push(n);
          cells.push(Math.round((n / s.size) * 1000) / 10);
        }
      }
      return { cohort: s.cohort, size: s.size, cells, counts };
    })
    .sort((a, b) => (a.cohort < b.cohort ? 1 : -1));
}

export async function getCohortRetention(tenantId: string, now: Date = new Date(), tzOverride?: string): Promise<CohortRow[]> {
  const tz = tzOverride ?? (await getTenantTimezone(tenantId));
  const from = monthStartZoned(now, -(COHORT_MAX_COHORTS - 1), tz);
  const to = monthStartZoned(now, 1, tz);
  return withTenantContext(tenantId, async (tx) => {
    const sizes = await tx.$queryRaw<{ cohort: string; size: number }[]>`
      SELECT to_char(date_trunc('month', (u."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text), 'YYYY-MM') AS cohort, COUNT(*)::int AS size
      FROM "User" u
      WHERE u."tenantId" = ${tenantId} AND ${CUSTOMER_ONLY} AND u."createdAt" >= ${from} AND u."createdAt" < ${to}
      GROUP BY 1`;
    if (sizes.length === 0) return [];
    const active = await tx.$queryRaw<{ cohort: string; k: number; n: number }[]>`
      SELECT to_char(c.cm, 'YYYY-MM') AS cohort,
             ((EXTRACT(YEAR FROM a.om) - EXTRACT(YEAR FROM c.cm)) * 12 + EXTRACT(MONTH FROM a.om) - EXTRACT(MONTH FROM c.cm))::int AS k,
             COUNT(*)::int AS n
      FROM (SELECT u.id, date_trunc('month', (u."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text) AS cm FROM "User" u
            WHERE u."tenantId" = ${tenantId} AND ${CUSTOMER_ONLY} AND u."createdAt" >= ${from} AND u."createdAt" < ${to}) c
      JOIN (SELECT DISTINCT o."customerId", date_trunc('month', (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text) AS om FROM "Order" o
            WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o."createdAt" < ${to} AND ${SPEND}) a
        ON a."customerId" = c.id AND a.om >= c.cm AND a.om < c.cm + interval '12 months'
      GROUP BY 1, 2`;
    return buildCohortTable(sizes, active, now, tz);
  });
}

export interface ClvResult {
  /** Integer minor units: net spend of paying customers / number of paying customers. */
  averageMinor: number;
  payingCustomers: number;
  currency: string;
}

export async function getCustomerLifetimeValue(tenantId: string): Promise<ClvResult> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ sumMinor: number; n: number; currency: string | null }[]>`
      SELECT COALESCE(SUM(s.spend), 0)::float8 AS "sumMinor", COUNT(*)::int AS n,
             (SELECT t."defaultCurrency" FROM "Tenant" t WHERE t.id = ${tenantId}) AS currency
      FROM (
        SELECT o."customerId", SUM(ROUND((o.total - o."refundedAmount") * 100)) AS spend
        FROM "Order" o
        JOIN "User" u ON u.id = o."customerId" AND u."tenantId" = ${tenantId} AND ${CUSTOMER_ONLY}
        WHERE o."tenantId" = ${tenantId} AND ${SPEND}
        GROUP BY o."customerId"
        HAVING SUM(o.total - o."refundedAmount") > 0
      ) s`;
    const r = rows[0];
    const n = r?.n ?? 0;
    return { averageMinor: n > 0 ? Math.round(Number(r!.sumMinor) / n) : 0, payingCustomers: n, currency: r?.currency ?? "USD" };
  });
}

export interface ProductTrend {
  months: string[]; // YYYY-MM, oldest first
  products: { productId: string; name: string; totalMinor: number; seriesMinor: number[] }[];
  currency: string;
}

/** Top-N products by revenue over the last TREND_MONTHS months; same OrderItem price*qty shape + revenuePredicate as 6.6's top products. */
export async function getProductPerformanceTrend(tenantId: string, now: Date = new Date(), tzOverride?: string): Promise<ProductTrend> {
  const tz = tzOverride ?? (await getTenantTimezone(tenantId));
  const from = monthStartZoned(now, -(TREND_MONTHS - 1), tz);
  const to = monthStartZoned(now, 1, tz);
  const months = Array.from({ length: TREND_MONTHS }, (_, i) => monthKeyZoned(now, -(TREND_MONTHS - 1) + i, tz));
  return withTenantContext(tenantId, async (tx) => {
    const top = await tx.$queryRaw<{ productId: string; name: string; total: number }[]>`
      SELECT oi."productId", (array_agg(oi.name ORDER BY o."createdAt" DESC))[1] AS name,
             SUM(ROUND(oi.price * oi.quantity * 100))::float8 AS total
      FROM "Order" o JOIN "OrderItem" oi ON oi."orderId" = o.id
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o."createdAt" < ${to} AND ${revenuePredicate}
      GROUP BY oi."productId" ORDER BY total DESC, oi."productId" LIMIT ${TREND_TOP_N}`;
    const tenantRow = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
    const currency = tenantRow?.defaultCurrency ?? "USD";
    if (top.length === 0) return { months, products: [], currency };
    const series = await tx.$queryRaw<{ productId: string; m: string; amt: number }[]>`
      SELECT oi."productId", to_char(date_trunc('month', (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text), 'YYYY-MM') AS m,
             SUM(ROUND(oi.price * oi.quantity * 100))::float8 AS amt
      FROM "Order" o JOIN "OrderItem" oi ON oi."orderId" = o.id
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o."createdAt" < ${to} AND ${revenuePredicate}
        AND oi."productId" = ANY(${top.map((t) => t.productId)})
      GROUP BY 1, 2`;
    const idx = new Map(series.map((s) => [`${s.productId}|${s.m}`, Number(s.amt)]));
    return {
      months,
      currency,
      products: top.map((t) => ({
        productId: t.productId,
        name: t.name,
        totalMinor: Number(t.total),
        seriesMinor: months.map((m) => idx.get(`${t.productId}|${m}`) ?? 0),
      })),
    };
  });
}

export interface DiagnosisFunnel {
  submitted: number;
  recommendationGiven: number;
  orderPlaced: number;
}

/**
 * Stage 1 all requests; Stage 2 = complete AND belowConfidenceThreshold = false (cleared the floor;
 * NOT recommendedProductIds non-empty; a "healthy plant" result is not a recommendation and is excluded; `complete` excludes in-flight/failed rows that default to
 * false); Stage 3 (F-405: a COHORT stage, so it can never exceed stage 2) = a stage-2 request whose resultingOrderId points to an order that was actually PAID (a later refunded/cancelled-after-payment order still counts; abandoned/unpaid ones do not - 16.1 sweep).
 */
export async function getDiagnosisFunnel(tenantId: string): Promise<DiagnosisFunnel> {
  return withTenantContext(tenantId, async (tx) => {
    const r = await tx.$queryRaw<{ submitted: number; rec: number; ord: number }[]>`
      SELECT COUNT(*)::int AS submitted,
             (COUNT(*) FILTER (WHERE d.status = 'complete' AND d."belowConfidenceThreshold" = false AND lower(COALESCE(d."detectedDisease", '')) <> 'healthy'))::int AS rec,
             (COUNT(*) FILTER (WHERE d.status = 'complete' AND d."belowConfidenceThreshold" = false AND lower(COALESCE(d."detectedDisease", '')) <> 'healthy' AND o.id IS NOT NULL AND NOT (o.status::text IN ('pending','payment_failed') OR (o.status::text = 'cancelled' AND o."stockDecrementedAt" IS NULL))))::int AS ord
      FROM "DiagnosisRequest" d LEFT JOIN "Order" o ON o.id = d."resultingOrderId" AND o."tenantId" = d."tenantId" WHERE d."tenantId" = ${tenantId} AND d."isSyntheticCheck" = false`;
    return { submitted: r[0]?.submitted ?? 0, recommendationGiven: r[0]?.rec ?? 0, orderPlaced: r[0]?.ord ?? 0 };
  });
}
