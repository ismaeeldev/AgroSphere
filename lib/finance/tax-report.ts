import { withTenantContext } from "@/lib/auth-db";
import { csvStreamHeader, csvStreamRow, type CsvColumn } from "@/lib/csv";

// F-1365: tax summary by month and currency for the bookkeeper / GST-VAT return. One row per (month, currency) over PAID orders (anything that was
// charged: payment_confirmed ... refunded / disputed). Amounts are what the orders recorded: tax = the Stripe Tax amount persisted on Order.tax.
// Refunded tax is the refund's pro-rata share of the order tax (the same rule credit notes use). The report does NOT split by tax rate or
// jurisdiction: Stripe Tax decides those and its own reports carry that detail.
export const TAX_REPORT_MAX_MONTHS = 36;
export interface TaxRow { month: string; currency: string; orders: number; net: number; tax: number; gross: number; refundedGross: number; refundedTax: number; netOfRefundsTax: number }

export async function readTaxReport(tenantId: string, from: Date, to: Date, tz: string = "UTC"): Promise<TaxRow[]> {
  const rows = await withTenantContext(tenantId, (tx) => tx.$queryRaw<Record<string, unknown>[]>`
    SELECT to_char(date_trunc('month', (o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}::text), 'YYYY-MM') AS month, upper(o.currency) AS currency, count(*)::int AS orders,
           coalesce(sum(o.total - o.tax), 0) AS net, coalesce(sum(o.tax), 0) AS tax, coalesce(sum(o.total), 0) AS gross,
           coalesce(sum(o."refundedAmount"), 0) AS refunded_gross,
           coalesce(sum(CASE WHEN o.total > 0 THEN round(o."refundedAmount" * o.tax / o.total, 2) ELSE 0 END), 0) AS refunded_tax
    FROM "Order" o
    WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
      AND o.status IN ('payment_confirmed','payment_confirmed_oversold','processing','shipped','delivered','refunded','disputed')
    GROUP BY 1, 2 ORDER BY 1, 2`);
  return rows.map((r) => {
    const tax = Number(r.tax), refundedTax = Number(r.refunded_tax);
    return { month: String(r.month), currency: String(r.currency), orders: Number(r.orders), net: Number(r.net), tax, gross: Number(r.gross), refundedGross: Number(r.refunded_gross), refundedTax, netOfRefundsTax: Math.round((tax - refundedTax) * 100) / 100 };
  });
}

const money = (n: number) => n.toFixed(2);
export const taxColumns: CsvColumn<TaxRow>[] = [
  { header: "Month", value: (r) => r.month },
  { header: "Currency", value: (r) => r.currency },
  { header: "Orders", value: (r) => r.orders },
  { header: "Net sales (excl. tax)", value: (r) => money(r.net) },
  { header: "Tax collected", value: (r) => money(r.tax) },
  { header: "Gross sales", value: (r) => money(r.gross) },
  { header: "Refunded (gross)", value: (r) => money(r.refundedGross) },
  { header: "Tax refunded (pro rata)", value: (r) => money(r.refundedTax) },
  { header: "Tax payable (collected - refunded)", value: (r) => money(r.netOfRefundsTax) },
  // F-1365: orders store only the total tax (Stripe Tax holds the per-rate / per-jurisdiction split), so this is a BLENDED rate: tax collected / net sales.
  { header: "Blended effective tax rate %", value: (r) => (r.net > 0 ? ((r.tax / r.net) * 100).toFixed(2) : "") },
];
export function taxReportCsv(rows: TaxRow[]): string {
  return csvStreamHeader(taxColumns) + rows.map((r) => csvStreamRow(r, taxColumns)).join("");
}
