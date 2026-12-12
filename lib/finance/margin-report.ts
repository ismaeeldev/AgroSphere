import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";

// F-1310: gross margin by month and currency over PAID orders, from the unit cost snapshotted on each order line. Lines sold before a cost was entered
// have no cost: they are counted as "lines without cost" and EXCLUDED from cost and margin, so the margin is never overstated by treating them as free.
// Revenue here is the line price x quantity (before order-level discount and tax); margin % is against the revenue of the lines that have a cost.
export interface MarginRow { month: string; currency: string; revenue: number; revenueWithCost: number; cogs: number; grossMargin: number; marginPercent: number | null; lines: number; linesWithoutCost: number }

export async function readMarginReport(tenantId: string, from: Date, to: Date, tz: string = "UTC"): Promise<MarginRow[]> {
  const rows = await withTenantContext(tenantId, (tx) => tx.$queryRaw<Record<string, unknown>[]>`
    SELECT to_char(date_trunc('month', (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text), 'YYYY-MM') AS month, upper(o.currency) AS currency,
           coalesce(sum(oi.price * oi.quantity), 0) AS revenue,
           coalesce(sum(CASE WHEN oi."costPrice" IS NOT NULL THEN oi.price * oi.quantity END), 0) AS revenue_with_cost,
           coalesce(sum(oi."costPrice" * oi.quantity), 0) AS cogs,
           count(*)::int AS lines, count(*) FILTER (WHERE oi."costPrice" IS NULL)::int AS lines_without_cost
    FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
    WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
      AND o.status IN ('payment_confirmed','payment_confirmed_oversold','processing','shipped','delivered','refunded','disputed')
    GROUP BY 1, 2 ORDER BY 1, 2`);
  return rows.map((r) => {
    const revenueWithCost = Number(r.revenue_with_cost), cogs = Number(r.cogs);
    const grossMargin = Math.round((revenueWithCost - cogs) * 100) / 100;
    return { month: String(r.month), currency: String(r.currency), revenue: Number(r.revenue), revenueWithCost, cogs, grossMargin, marginPercent: revenueWithCost > 0 ? Math.round((grossMargin / revenueWithCost) * 1000) / 10 : null, lines: Number(r.lines), linesWithoutCost: Number(r.lines_without_cost) };
  });
}

const money = (n: number) => n.toFixed(2);
export const marginColumns: CsvColumn<MarginRow>[] = [
  { header: "Month", value: (r) => r.month },
  { header: "Currency", value: (r) => r.currency },
  { header: "Sales (lines, before discount and tax)", value: (r) => money(r.revenue) },
  { header: "Sales of lines with a cost", value: (r) => money(r.revenueWithCost) },
  { header: "Cost of goods sold", value: (r) => money(r.cogs) },
  { header: "Gross margin", value: (r) => money(r.grossMargin) },
  { header: "Margin %", value: (r) => (r.marginPercent === null ? "" : r.marginPercent.toFixed(1)) },
  { header: "Order lines", value: (r) => r.lines },
  { header: "Lines without a cost (excluded from margin)", value: (r) => r.linesWithoutCost },
];
export function marginReportCsv(rows: MarginRow[]): string {
  return csvStreamHeader(marginColumns) + rows.map((r) => csvStreamRow(r, marginColumns)).join("");
}
