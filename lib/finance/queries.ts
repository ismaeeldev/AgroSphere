import { Prisma, type OrderStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import type { FinanceRange } from "./ranges";
import { localYmd, normalizeTimeZone, zonedMidnightUtc } from "@/lib/tz";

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
/**
 * Money-bearing predicate for the revenue SUM: revenuePredicate plus lost disputes. A lost dispute
 * keeps the order's revenue minus ONLY the disputed amount (Stripe withdrew just that), so a
 * partially disputed order still contributes the rest. Order COUNTS keep using revenuePredicate.
 */
const lostDisputePredicate = Prisma.sql`(o."disputeOutcome" = 'lost')`;
export const revenueAmountPredicate = Prisma.sql`(o.status = ANY(CAST(${REVENUE_STATUSES} AS "OrderStatus"[])) OR (o.status = 'disputed' AND o."disputeOutcome" IN ('won', 'lost')))`;
/** Net revenue of one order: total - refunded - (disputed amount when the dispute was lost). */
export const revenueNetExpr = Prisma.sql`(o.total - o."refundedAmount" - CASE WHEN ${lostDisputePredicate} THEN LEAST(COALESCE(o."disputeAmount", o.total), o.total - o."refundedAmount") ELSE 0 END)`;

/**
 * Orders whose Stripe processing fee was really paid: every captured payment, INCLUDING refunded and disputed ones
 * (Stripe never returns its processing fee on a refund, so the company bears it - docs/STRIPE-FEE-PASSTHROUGH.md).
 * Order.applicationFeeAmount IS that fee (estimate at checkout, replaced by the actual once reconciled).
 */
// A-012: a PAID order the customer cancelled (refunded in full, status `cancelled`, PaymentIntent on file) kept Stripe's fee with the company as well.
export const feeBearingPredicate = Prisma.sql`(o.status = ANY(CAST(${REVENUE_STATUSES} AS "OrderStatus"[])) OR o.status IN ('refunded', 'disputed') OR (o.status = 'cancelled' AND o."stripePaymentIntentId" IS NOT NULL))`;

export const revenuePredicate = Prisma.sql`(o.status = ANY(CAST(${REVENUE_STATUSES} AS "OrderStatus"[])) OR (o.status = 'disputed' AND o."disputeOutcome" = 'won'))`;

/**
 * "Counts as a paid order" for order COUNTS / AOV. = revenuePredicate PLUS a lost dispute that still kept money
 * (Stripe withdrew only disputeAmount, so net > 0). Without this, such an order contributed revenue to the SUM but not
 * to the count, which inflated AOV (revenue / orders). A fully lost dispute (net 0) is still not an order.
 */
export const orderCountPredicate = Prisma.sql`(${revenuePredicate} OR (o.status = 'disputed' AND o."disputeOutcome" = 'lost' AND (o.total - o."refundedAmount") - LEAST(COALESCE(o."disputeAmount", o.total), o.total - o."refundedAmount") > 0))`;

interface RangeWindow {
  start: Date;
  end: Date; // exclusive
  unit: "day" | "month";
  prevStart: Date; // comparison window for the top-products trend: [prevStart, prevEnd)
  prevEnd: Date;
}

/**
 * Tenant-local calendar buckets (`tz` = Tenant.timezone, default UTC). "Nd" = the last N local days
 * including today; "ytd" = Jan 1 (local) to now, monthly. For tz "UTC" this is identical to the
 * original UTC behaviour.
 */
export function rangeWindow(range: FinanceRange, now: Date = new Date(), tz: string = "UTC"): RangeWindow {
  const { y, m, d } = localYmd(now, tz);
  const end = zonedMidnightUtc(y, m, d + 1, tz);
  if (range === "ytd") {
    const start = zonedMidnightUtc(y, 1, 1, tz);
    // Same year-to-date span LAST year (Jan 1 -> this calendar day, last year) — comparing a
    // partial year against a whole previous year would bias every trend downwards.
    const prevStart = zonedMidnightUtc(y - 1, 1, 1, tz);
    const prevEnd = zonedMidnightUtc(y - 1, m, d + 1, tz);
    return { start, end, unit: "month", prevStart, prevEnd };
  }
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const start = zonedMidnightUtc(y, m, d + 1 - days, tz);
  return { start, end, unit: "day", prevStart: zonedMidnightUtc(y, m, d + 1 - 2 * days, tz), prevEnd: start };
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
  /** Stripe processing fees paid on the period's orders (passed through at cost; NOT an AgroSphere fee). */
  stripeFees: number;
  /** revenue - stripeFees: what the company actually keeps. */
  netToYou: number;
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
  /** IANA timezone the windows/buckets were computed in (Tenant.timezone). */
  timezone: string;
}

/** `rows[].bucket` are tenant-local naive timestamps (read back as UTC), so their ISO date IS the local date. */
function fillSeries(window: RangeWindow, rows: { bucket: Date; revenue: Prisma.Decimal | null; orders: number }[], tz: string = "UTC"): RevenuePoint[] {
  const byKey = new Map(rows.map((r) => [r.bucket.toISOString().slice(0, 10), r]));
  const points: RevenuePoint[] = [];
  const s = localYmd(window.start, tz);
  const e = localYmd(window.end, tz);
  const cursor = new Date(Date.UTC(s.y, s.m - 1, s.d));
  const endCursor = new Date(Date.UTC(e.y, e.m - 1, e.d));
  while (cursor < endCursor) {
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
  options: { includeTopProducts: boolean; timezone?: string }
): Promise<FinanceOverview> {
  return withTenantContext(tenantId, async (tx) => {
    // Tenant-local windows/buckets: read Tenant.timezone unless the caller supplied one (tests).
    const tz =
      options.timezone !== undefined
        ? normalizeTimeZone(options.timezone)
        : normalizeTimeZone((await tx.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }))?.timezone);
    const w = rangeWindow(range, new Date(), tz);
    // One round trip for the tiles + currency + the all-time "has ever sold" flag. "No sales yet"
    // means never ANY paid order — a tenant whose only order was later refunded or disputed has
    // had a sale, so it gets the (flat) chart, not the brand-new-tenant EmptyState.
    const summaryRows = await tx.$queryRaw<
      {
        revenue: Prisma.Decimal | null;
        orders: number;
        refunded: Prisma.Decimal | null;
        refundedCount: number;
        fees: Prisma.Decimal | null;
        currency: string | null;
        anySale: boolean;
      }[]
    >`
      SELECT
        COALESCE(SUM(${revenueNetExpr}) FILTER (WHERE ${revenueAmountPredicate}), 0) AS revenue,
        (COUNT(*) FILTER (WHERE ${orderCountPredicate}))::int AS orders,
        COALESCE(SUM(CASE WHEN o.status = 'refunded' THEN o.total ELSE o."refundedAmount" END), 0) AS refunded,
        (COUNT(*) FILTER (WHERE o.status = 'refunded' OR o."refundedAmount" > 0))::int AS "refundedCount",
        COALESCE(SUM(o."applicationFeeAmount") FILTER (WHERE ${feeBearingPredicate}), 0) AS fees,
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
    const stripeFees = Number(s?.fees ?? 0);

    const seriesRows = await tx.$queryRaw<{ bucket: Date; revenue: Prisma.Decimal | null; orders: number }[]>`
      SELECT date_trunc(${w.unit}, (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}) AS bucket, SUM(${revenueNetExpr}) AS revenue, (COUNT(*) FILTER (WHERE ${orderCountPredicate}))::int AS orders
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${w.start} AND o."createdAt" < ${w.end} AND ${revenueAmountPredicate}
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
        stripeFees,
        netToYou: Math.round((revenue - stripeFees) * 100) / 100,
      },
      series: fillSeries(w, seriesRows, tz),
      hasAnySales: !!s?.anySale,
      topProducts,
      timezone: tz,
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
    ORDER BY units DESC, revenue DESC, oi."productId"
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

/** Minimal Stripe surface used by getPayouts (injectable for tests). */
export interface PayoutStripeLike {
  payouts: { list(p: { limit: number }, o: { stripeAccount: string }): Promise<{ data: { id: string; arrival_date: number; amount: number; currency: string; status: string }[] }> };
  balanceTransactions: { list(p: { payout: string; limit: number; expand: string[]; starting_after?: string }, o: { stripeAccount: string }): Promise<{ data: { id?: string; type: string; source: unknown }[]; has_more?: boolean }> };
}

/**
 * SD-205: payout reconciliation from the tenant's Stripe Connect account (stripe.payouts.list, then the balance
 * transactions of each payout; a charge-type transaction links to an Order through its PaymentIntent). Graceful:
 * no Connect account, or any Stripe error, returns [] (the panel shows its empty state); the error is logged by name only.
 */
export async function getPayouts(tenantId: string, stripeOverride?: PayoutStripeLike): Promise<PayoutRow[]> {
  const t = await withTenantContext(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { stripeConnectAccountId: true } }));
  const acct = t?.stripeConnectAccountId;
  if (!acct) return [];
  try {
    const stripe: PayoutStripeLike = stripeOverride ?? ((await import("@/lib/stripe/client")).getStripe() as unknown as PayoutStripeLike);
    const list = await stripe.payouts.list({ limit: 10 }, { stripeAccount: acct });
    const rows: PayoutRow[] = [];
    for (const p of list.data) {
      // F-3614: every page of the payout's transactions, not just the first 100 (a payout can carry 150+ charges).
      const piIds = new Set<string>();
      let startingAfter: string | undefined;
      for (let page = 0; page < 50; page++) {
        const txns: { data: { id?: string; type: string; source: unknown }[]; has_more?: boolean } = await stripe.balanceTransactions.list({ payout: p.id, limit: 100, expand: ["data.source"], ...(startingAfter ? { starting_after: startingAfter } : {}) }, { stripeAccount: acct });
        for (const bt of txns.data) {
          if (bt.type !== "charge" && bt.type !== "payment") continue;
          const src = bt.source as { payment_intent?: string | { id: string } | null } | string | null;
          if (!src || typeof src === "string") continue;
          const pi = typeof src.payment_intent === "string" ? src.payment_intent : src.payment_intent?.id;
          if (pi) piIds.add(pi);
        }
        if (!txns.has_more || txns.data.length === 0) break;
        startingAfter = txns.data[txns.data.length - 1].id;
        if (!startingAfter) break;
      }
      const orders = piIds.size === 0 ? [] : await withTenantContext(tenantId, (tx) => tx.order.findMany({ where: { tenantId, stripePaymentIntentId: { in: [...piIds] } }, select: { id: true } }));
      rows.push({ payoutId: p.id, arrivalDate: new Date(p.arrival_date * 1000).toISOString(), amount: fromMinorUnits(p.amount, p.currency), currency: p.currency.toUpperCase(), status: p.status, linkedOrderIds: orders.map((o) => o.id) });
    }
    return rows;
  } catch (err) {
    console.warn("[finance] getPayouts failed:", err instanceof Error ? err.name : "error");
    return [];
  }
}

// ---- Module 12.6 named exports (extracted for the Dashboard Home composition layer) -----------
// Behavior-preserving: both reuse the EXACT predicates above (revenuePredicate / the dispute-log
// "open" definition) so the Dashboard Home can never drift from the Finance page.

export interface RevenueWindowTotals {
  /** Integer minor units (cents) of SUM(total - refundedAmount) over revenue orders in [start, end). */
  revenueMinor: number;
  orderCount: number;
  currency: string;
}

/** Revenue for an arbitrary UTC window, computed in SQL with Module 6.6's revenuePredicate + refund netting. */
export async function getRevenueForWindow(tenantId: string, start: Date, end: Date): Promise<RevenueWindowTotals> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ revenueMinor: number; orders: number; currency: string | null }[]>`
      SELECT
        COALESCE(SUM(ROUND(${revenueNetExpr} * 100)) FILTER (WHERE ${revenueAmountPredicate}), 0)::float8 AS "revenueMinor",
        (COUNT(*) FILTER (WHERE ${orderCountPredicate}))::int AS orders,
        (SELECT t."defaultCurrency" FROM "Tenant" t WHERE t.id = ${tenantId}) AS currency
      FROM "Order" o
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${start} AND o."createdAt" < ${end}
    `;
    const r = rows[0];
    return { revenueMinor: Number(r?.revenueMinor ?? 0), orderCount: r?.orders ?? 0, currency: r?.currency ?? "USD" };
  });
}

/**
 * Open disputes = the rows getDisputes() lists with `disputeOutcome IS NULL` (same OR-filter as the
 * dispute log: status disputed, or a reason recorded). Count only; the Finance log has the rows.
 */
export async function getOpenDisputeCount(tenantId: string): Promise<number> {
  return withTenantContext(tenantId, (tx) =>
    tx.order.count({
      // Same OR-filter as getDisputes(): a disputed order whose reason has not been recorded yet is still open.
      where: { tenantId, disputeOutcome: null, OR: [{ status: "disputed" }, { disputeReason: { not: null } }] },
    })
  );
}
