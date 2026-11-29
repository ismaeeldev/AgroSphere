import { revenueAmountPredicate, revenueNetExpr } from "@/lib/finance/queries";
import { Prisma } from "@prisma/client";
import { platformAnalyticsDb } from "@/lib/platform-analytics-db";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Super Admin audit C - range totals for the overview comparison. Uses the existing sanctioned BYPASSRLS client (read-only SELECTs) and the
// same predicates as the tiles. Audited once per call like every other platform analytics read.
const DAY = 86_400_000;
const NET_MINOR = Prisma.sql`round(${revenueNetExpr} * 100)`;
const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export interface RangeTotals { signups: number; churn: number; gmv: { currency: string; minor: number }[] }

/** `from`/`to` are inclusive UTC dates (YYYY-MM-DD); the window is [from 00:00, to + 1 day). */
export async function getRangeTotals(from: string, to: string): Promise<RangeTotals> {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + DAY);
  const [r] = await platformAnalyticsDb.$queryRaw<{ signups: number; churn: number }[]>`
    SELECT (SELECT count(*)::int FROM "Tenant" t WHERE t."isDemo" = false AND t."createdAt" >= ${start}::timestamp AND t."createdAt" < ${end}::timestamp) AS signups,
           (SELECT count(*)::int FROM "Tenant" t WHERE t."isDemo" = false
              AND (t."deletedAt" IS NOT NULL OR (t."status" IN ('suspended', 'cancelled') AND t."suspendedAt" IS NOT NULL))
              AND COALESCE(t."deletedAt", t."suspendedAt") >= ${start}::timestamp AND COALESCE(t."deletedAt", t."suspendedAt") < ${end}::timestamp) AS churn`;
  const g = await platformAnalyticsDb.$queryRaw<{ currency: string; v: bigint }[]>`
    SELECT o."currency" AS currency, COALESCE(sum(${NET_MINOR}), 0)::bigint AS v
    FROM "Order" o JOIN "Tenant" t ON t."id" = o."tenantId"
    WHERE t."isDemo" = false AND ${revenueAmountPredicate} AND o."createdAt" >= ${start}::timestamp AND o."createdAt" < ${end}::timestamp
    GROUP BY o."currency" ORDER BY o."currency"`;
  await withPlatformContext((tx) =>
    tx.auditLog.create({ data: { actorUserId: null, actorNameSnapshot: "system:getRangeTotals", tenantId: null, action: AUDIT_ACTIONS.PLATFORM_ANALYTICS_QUERY, targetType: "PlatformAnalytics", targetId: null, metadata: { fn: "getRangeTotals", from, to } } }),
  );
  return { signups: num(r?.signups), churn: num(r?.churn), gmv: g.map((x) => ({ currency: x.currency, minor: num(x.v) })) };
}
