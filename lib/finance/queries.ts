import { Prisma, type OrderStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import type { FinanceRange } from "./ranges";

export { FINANCE_RANGES, parseFinanceRange, type FinanceRange } from "./ranges";

// ============================================================================================
// Module 6.6 (SRS 3.5.3) — Finance & Revenue read queries (local Order table). Every query runs
// inside withTenantContext, so RLS confines it to the caller's tenant.
//
// REVENUE DEFINITION — "the read view always reflects actual settled state" (SRS 3.5.3):
//   counted : payment_confirmed, payment_confirmed_oversold (payment WAS captured), processing,
//             shipped, delivered, and disputed ONLY once the dispute closed as `won`
//   excluded: refunded (netted out — for EVERY plan, including Startup, whose staff can't initiate
//             a refund themselves but whose orders can still be refunded via platform support or
//             Module 8.5's webhook), cancelled, pending, payment_failed, and an open/lost dispute
//             (Stripe withdraws the disputed funds from the balance when the dispute opens).
// Because refunded orders are EXCLUDED by status (not subtracted from a cached total), a refund
// is reflected on the very next read — no recalculation step and no stale cache.
// Revenue = Order.total (gross amount the farmer paid, incl. tax), bucketed by Order.createdAt
// (no separate paidAt column exists). Module 8.5: partial refunds are netted out too — revenue is
// Order.total minus Order.refundedAmount (webhook-confirmed, cumulative), so a partially refunded
// order still counts, for what the tenant actually kept.
// ============================================================================================

export const REVENUE_STATUSES: OrderStatus[] = [
  "payment_confirmed",
  "payment_confirmed_oversold",
  "processing",
  "shipped",
  "delivered",
];

/** SQL predicate for "this order's money counts as revenue". `o` = the Order alias. */
const revenuePredicate = Prisma.sql`(o.status = ANY(CAST(${REVENUE_STATUSES} AS "OrderStatus"[])) OR (o.status = 'disputed' AND o."disputeOutcome" = 'won'))`;


interface RangeWindow {
  start: Date;
  end: Date; // exclusive
  unit: "day" | "month";
  prevStart: Date; // comparison window for the top-products trend: [prevStart, prevEnd)
  prevEnd: Date;
}

/** UTC calendar buckets. "Nd" = the last N days including today; "ytd" = Jan 1 (UTC) to now, monthly. */
export function rangeWindow(range: FinanceRange, now: Date = new Date()): RangeWindow {
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(todayStart.getTime() + 86_400_000);
  if (range === "ytd") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    // Same year-to-date span LAST year (Jan 1 -> this calendar day, last year) — comparing a
    // partial year against a whole previous year would bias every trend downwards.
    const prevStart = new Date(Date.UTC(now.getUTCFullYear() - 1, 0, 1));
    const prevEnd = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate() + 1));
    return { start, end, unit: "month", prevStart, prevEnd };
  }
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const start = new Date(end.getTime() - days * 86_400_000);
  return { start, end, unit: "day", prevStart: new Date(start.getTime() - days * 86_400_000), prevEnd: start };
}

export interface RevenuePoint {
  bucket: string; // ISO date of the bucket start (UTC)
  revenue: number;
  orders: number;
}

export interface FinanceSummary {
  revenue: number;
  orderCount: number;
  averageOrderValue: number;
  refundedAmount: number;
  refundedCount: number;
}

export interface TopProductRow {
  productId: string;
  name: string;
  units: number;
  revenue: number;
  orders: number;
  /** Units in the previous equally-long window; null when there were none (trend = "new"). */
  previousUnits: number | null;
}

export interface FinanceOverview {
  range: FinanceRange;
  currency: string;
  summary: FinanceSummary;
  series: RevenuePoint[];
  /** All-time: has this tenant EVER had a paid order? false => the no-sales EmptyState. */
  hasAnySales: boolean;
  /** Only populated for Standard+ (the caller decides — see includeTopProducts). */
  topProducts: TopProductRow[] | null;
}

function fillSeries(window: RangeWindow, rows: { bucket: Date; revenue: Prisma.Decimal | null; orders: number }[]): RevenuePoint[] {
  const byKey = new Map(rows.map((r) => [r.bucket.toISOString().slice(0, 10), r]));
  const points: RevenuePoint[] = [];
  const cursor = new Date(window.start);
  while (cursor < window.end) {
    const key = cursor.toISOString().slice(0, 10);
    const row = byKey.get(key);
    points.push({ bucket: key, revenue: row ? Number(row.revenue ?? 0) : 0, orders: row ? row.orders : 0 });
    if (window.unit === "day") cursor.setUTCDate(cursor.getUTCDate() + 1);
    else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return points;
}

export async function getFinanceOverview(
  tenantId: string,
  range: FinanceRange,
  options: { includeTopProducts: boolean }
): Promise<FinanceOverview> {
  const w = rangeWindow(range);
  return withTenantContext(tenantId, async (tx) => {
    // One round trip for the tiles + currency + the all-time "has ever sold" flag. "No sales yet"
    // means never ANY paid order — a tenant whose only order was later refunded or disputed has
    // had a sale, so it gets the (flat) chart, not the brand-new-tenant EmptyState.
    const summaryRows = await tx.$queryRaw<
      {
        revenue: Prisma.Decimal | null;
        orders: number;
        refunded: Prisma.Decimal | null;
        refundedCount: number;
        currency: string | null;
        anySale: boolean;
      }[]
    >`
      SELECT
        COALESCE(SUM(o.total - o."refundedAmount") FILTER (WHERE ${revenuePredicate}), 0) AS revenue,
        (COUNT(*) FILTER (WHERE ${revenuePredicate}))::int AS orders,
        COALESCE(SUM(CASE WHEN o.status = 'refunded' THEN o.total ELSE o."refundedAmount" END), 0) AS refunded,
        (COUNT(*) FILTER (WHERE o.status = 'refunded'))::int AS "refundedCount",
        (SELECT t."defaultCurrency" FROM "Tenant" t WHERE t.id = ${tenantId}) AS currency,
        EXISTS (
          SELECT 1 FROM "Order" o
          WHERE o."tenantId" = ${tenantId}
            AND (${revenuePredicate} OR o.status IN ('refunded', 'disputed'))
        ) AS "anySale"
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${w.start} AND o."createdAt" < ${w.end}
    `;
    const s = summaryRows[0];
    const revenue = Number(s?.revenue ?? 0);
    const orderCount = s?.orders ?? 0;

    const seriesRows = await tx.$queryRaw<{ bucket: Date; revenue: Prisma.Decimal | null; orders: number }[]>`
      SELECT date_trunc(${w.unit}, o."createdAt") AS bucket, SUM(o.total - o."refundedAmount") AS revenue, COUNT(*)::int AS orders
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${w.start} AND o."createdAt" < ${w.end} AND ${revenuePredicate}
      GROUP BY 1
      ORDER BY 1
    `;

    let topProducts: TopProductRow[] | null = null;
    if (options.includeTopProducts) {
      topProducts = await queryTopProducts(tx, tenantId, w);
    }

    return {
      range,
      currency: s?.currency ?? "USD",
      summary: {
        revenue,
        orderCount,
        averageOrderValue: orderCount > 0 ? Math.round((revenue / orderCount) * 100) / 100 : 0,
        refundedAmount: Number(s?.refunded ?? 0),
        refundedCount: s?.refundedCount ?? 0,
      },
      series: fillSeries(w, seriesRows),
      hasAnySales: !!s?.anySale,
      topProducts,
    };
  });
}

/**
 * Standard+ Top-Selling Products. Shape chosen to stay index-backed as order history grows: the
 * Order side is range-restricted through Order_tenantId_status_createdAt_idx (tenantId + status
 * + createdAt — the revenue predicate's status list and the createdAt window both hit it), and
 * OrderItem is reached through OrderItem_orderId_idx; aggregation is a single GROUP BY on the
 * already-narrowed join, never a full OrderItem scan. Units/revenue use the OrderItem price/name
 * SNAPSHOTS (what was actually sold), not live Product values.
 */
async function queryTopProducts(tx: Prisma.TransactionClient, tenantId: string, w: RangeWindow): Promise<TopProductRow[]> {
  const rows = await tx.$queryRaw<{ productId: string; name: string; units: number; revenue: Prisma.Decimal; orders: number }[]>`
    SELECT oi."productId", (array_agg(oi.name ORDER BY o."createdAt" DESC))[1] AS name,
           SUM(oi.quantity)::int AS units, SUM(oi.price * oi.quantity) AS revenue,
           COUNT(DISTINCT oi."orderId")::int AS orders
    FROM "Order" o
    JOIN "OrderItem" oi ON oi."orderId" = o.id
    WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${w.start} AND o."createdAt" < ${w.end} AND ${revenuePredicate}
    GROUP BY oi."productId"
    ORDER BY units DESC, revenue DESC
    LIMIT 10
  `;
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.productId);
  const prev = await tx.$queryRaw<{ productId: string; units: number }[]>`
    SELECT oi."productId", SUM(oi.quantity)::int AS units
    FROM "Order" o
    JOIN "OrderItem" oi ON oi."orderId" = o.id
    WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${w.prevStart} AND o."createdAt" < ${w.prevEnd} AND ${revenuePredicate}
      AND oi."productId" = ANY(${ids})
    GROUP BY oi."productId"
  `;
  const prevBy = new Map(prev.map((p) => [p.productId, p.units]));
  return rows.map((r) => ({
    productId: r.productId,
    name: r.name,
    units: r.units,
    revenue: Number(r.revenue),
    orders: r.orders,
    previousUnits: prevBy.get(r.productId) ?? null,
  }));
}

// ---- Dispute/Chargeback log (Standard+) -------------------------------------------------------

export interface DisputeRow {
  orderId: string;
  orderTotal: number;
  disputeAmount: number | null;
  disputeReason: string | null;
  /** Straight from Order.disputeEvidenceDueBy (Stripe evidence_details.due_by) — never assumed. */
  disputeEvidenceDueBy: string | null;
  disputeOutcome: "won" | "lost" | null;
  status: OrderStatus;
  createdAt: string;
}

/**
 * Reads the four Module-8.5-populated dispute fields. CROSS-MODULE FIELD-SHAPE DEPENDENCY: this
 * query selects Order.disputeReason / disputeEvidenceDueBy / disputeAmount / disputeOutcome by
 * these exact names; Module 8.5 must populate exactly these columns (see prisma/schema.prisma's
 * Order model and PROJECT-STATE.md). Until Module 8 exists nothing writes them, so this returns [].
 */
export async function getDisputes(tenantId: string): Promise<DisputeRow[]> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.order.findMany({
      where: {
        tenantId,
        OR: [{ status: "disputed" }, { disputeReason: { not: null } }, { disputeOutcome: { not: null } }],
      },
      select: {
        id: true,
        total: true,
        status: true,
        createdAt: true,
        disputeReason: true,
        disputeEvidenceDueBy: true,
        disputeAmount: true,
        disputeOutcome: true,
      },
      // OPEN disputes first (they're the ones with a live deadline to act on), most urgent first;
      // closed ones (outcome set) after, most recent first. The DB order keeps every open dispute
      // inside the 100-row window; the JS sort below fixes the closed tail's direction.
      orderBy: [
        { disputeOutcome: { sort: "asc", nulls: "first" } },
        { disputeEvidenceDueBy: { sort: "asc", nulls: "last" } },
        { createdAt: "desc" },
      ],
      take: 100,
    });
    const due = (d: Date | null) => d?.getTime() ?? Number.POSITIVE_INFINITY;
    rows.sort((a, b) => {
      const aOpen = a.disputeOutcome === null;
      const bOpen = b.disputeOutcome === null;
      if (aOpen !== bOpen) return aOpen ? -1 : 1;
      if (aOpen) {
        const da = due(a.disputeEvidenceDueBy);
        const db = due(b.disputeEvidenceDueBy);
        return da === db ? 0 : da < db ? -1 : 1;
      }
      return (b.disputeEvidenceDueBy?.getTime() ?? 0) - (a.disputeEvidenceDueBy?.getTime() ?? 0);
    });
    return rows.map((r) => ({
      orderId: r.id,
      orderTotal: Number(r.total),
      disputeAmount: r.disputeAmount === null ? null : Number(r.disputeAmount),
      disputeReason: r.disputeReason,
      disputeEvidenceDueBy: r.disputeEvidenceDueBy?.toISOString() ?? null,
      disputeOutcome: r.disputeOutcome,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}

// ---- Payout status / reconciliation -----------------------------------------------------------

export type PayoutStatusKind = "not_connected" | "onboarding_incomplete" | "active";

export async function getPayoutStatus(tenantId: string): Promise<PayoutStatusKind> {
  return withTenantContext(tenantId, async (tx) => {
    const t = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { stripeConnectAccountId: true, stripeOnboardingComplete: true },
    });
    if (!t?.stripeConnectAccountId) return "not_connected";
    return t.stripeOnboardingComplete ? "active" : "onboarding_incomplete";
  });
}

export interface PayoutRow {
  payoutId: string;
  arrivalDate: string;
  amount: number;
  currency: string;
  status: string;
  linkedOrderIds: string[];
}

/**
 * MODULE 8 SEAM — payout reconciliation needs the tenant's Stripe Connect payouts + balance
 * transactions (stripe.payouts.list / balanceTransactions.list with {payout} on the connected
 * account), which don't exist until Module 8. Returns [] so the table renders its empty state;
 * Module 8 replaces this one function body and keeps the PayoutRow shape.
 */
export async function getPayouts(tenantId: string): Promise<PayoutRow[]> {
  void tenantId;
  return [];
}
