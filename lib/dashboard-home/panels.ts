import { withTenantContext } from "@/lib/auth-db";
import { getFinanceOverview, type RevenuePoint } from "@/lib/finance/queries";
import { cache } from "react";
import type { OrderStatus } from "@prisma/client";

// Dashboard Home panels (presentation redesign). Every number comes from an EXISTING source:
//   revenue trend -> lib/finance/queries getFinanceOverview (same 30d series as the Finance page)
//   recent orders -> the Orders table, newest first, hard capped at 6 rows (14.8 query caps)
//   low stock     -> the same predicate as getLowStockCount, capped at 5 rows
// Errors propagate so the calling widget renders its own error card (never a misleading empty state).

export interface RevenueTrend {
  currency: string;
  series: RevenuePoint[];
  total: number;
  orderCount: number;
  hasAnySales: boolean;
}

export const getRevenueTrend = cache(async (tenantId: string): Promise<RevenueTrend> => {
  const o = await getFinanceOverview(tenantId, "30d", { includeTopProducts: false });
  return { currency: o.currency, series: o.series, total: o.summary.revenue, orderCount: o.summary.orderCount, hasAnySales: o.hasAnySales };
});

export interface RecentOrderRow {
  id: string;
  status: OrderStatus;
  total: number;
  currency: string;
  createdAt: string;
  customerName: string;
}

export async function getRecentOrders(tenantId: string, limit = 6): Promise<RecentOrderRow[]> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.order.findMany({
      where: { tenantId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: Math.min(limit, 6),
      select: { id: true, status: true, total: true, currency: true, createdAt: true, customer: { select: { name: true } } },
    });
    return rows.map((r) => ({ id: r.id, status: r.status, total: Number(r.total), currency: r.currency, createdAt: r.createdAt.toISOString(), customerName: r.customer?.name ?? "Customer" }));
  });
}

export interface LowStockRow {
  id: string;
  name: string;
  stock: number;
  threshold: number;
}

export async function getLowStockProducts(tenantId: string, limit = 5): Promise<LowStockRow[]> {
  const take = Math.min(limit, 5);
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; name: string; stock: number; threshold: number }[]>`
      SELECT p."id", p."name", p."stock",
             COALESCE(p."lowStockThreshold", (SELECT COALESCE(t."defaultLowStockThreshold", 5) FROM "Tenant" t WHERE t."id" = ${tenantId}))::int AS threshold
      FROM "Product" p
      WHERE p."tenantId" = ${tenantId} AND p."archivedAt" IS NULL AND p."isActive" = true
        AND p."stock" <= COALESCE(p."lowStockThreshold", (SELECT COALESCE(t."defaultLowStockThreshold", 5) FROM "Tenant" t WHERE t."id" = ${tenantId}))
      ORDER BY p."stock" ASC, p."name" ASC
      LIMIT ${take}
    `;
    return rows.map((r) => ({ id: r.id, name: r.name, stock: Number(r.stock), threshold: Number(r.threshold) }));
  });
}

/**
 * Percent change between the first and second half of a series (pure; null when the baseline is 0).
 * The last point is the current, still running day, so it is left out (a partial day would understate the
 * second half); an odd leftover drops the oldest day so both halves cover the same number of full days.
 */
export function halfOverHalfChange(series: { revenue: number }[]): number | null {
  if (series.length < 4) return null;
  let done = series.slice(0, -1);
  if (done.length % 2 === 1) done = done.slice(1);
  const mid = done.length / 2;
  const a = done.slice(0, mid).reduce((s, p) => s + p.revenue, 0);
  const b = done.slice(mid).reduce((s, p) => s + p.revenue, 0);
  if (a <= 0) return null;
  return Math.round(((b - a) / a) * 1000) / 10;
}

/** Time-of-day greeting for a given instant in an IANA timezone (pure). */
export function greetingFor(now: Date, timeZone: string): string {
  let hour = 12;
  try {
    hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone }).format(now)) % 24;
  } catch {
    hour = now.getUTCHours();
  }
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
