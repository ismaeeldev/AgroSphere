// CSV builders for the Finance and Analytics charts. Each report builds its chart data through the SAME
// function the chart component uses (revenueChartData, trendChartData), so an export can never drift from
// what is plotted. Money cells are decimal major units ("12.50"), never a formatted string with a symbol.
import { currencyExponent, toMinor } from "@/lib/dashboard/chart-math";
import { tableToCsv, type ExportCell } from "@/lib/dashboard/table-export";

export type RevenueChartRow = { bucket: string; revenue: number; orders: number };

/** Finance series (major units from the query) -> the integer-minor rows the chart plots. */
export function revenueChartData(series: { bucket: string; revenue: number; orders: number }[], currency: string): RevenueChartRow[] {
  return series.map((p) => ({ bucket: p.bucket, revenue: toMinor(p.revenue, currency), orders: p.orders }));
}

/** Integer minor units -> exact decimal string in major units (JPY 0 dp, USD 2, KWD 3). */
export function minorToDecimal(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  if (!Number.isFinite(minor)) return "";
  return (minor / 10 ** exp).toFixed(exp);
}

export function revenueCsv(rows: RevenueChartRow[], unit: "day" | "month", currency: string): string {
  return tableToCsv(
    [unit === "month" ? "Month" : "Day", `Revenue (${currency})`, "Paid orders"],
    rows.map((r) => [r.bucket.slice(0, 10), minorToDecimal(r.revenue, currency), r.orders]),
  );
}

export function topProductsCsv(rows: { name: string; units: number; revenue: number; previousUnits: number | null }[], currency: string): string {
  return tableToCsv(
    ["Product", "Units", `Revenue (${currency})`, "Units in previous period"],
    rows.map((p) => [p.name, p.units, minorToDecimal(toMinor(p.revenue, currency), currency), p.previousUnits === null ? "new" : p.previousUnits]),
  );
}

/** Product-trend rows as the line chart plots them: { month, p0, p1, ... } in integer minor units. */
export function trendChartData(months: string[], series: { seriesMinor: number[] }[]): Record<string, string | number>[] {
  return months.map((m, i) => ({ month: m, ...Object.fromEntries(series.map((s, j) => [`p${j}`, s.seriesMinor[i]])) }));
}

export function trendCsv(months: string[], series: { name: string; seriesMinor: number[] }[], currency: string): string {
  return tableToCsv(
    ["Month", ...series.map((s) => `${s.name} (${currency})`)],
    months.map((m, i) => [m, ...series.map((s) => minorToDecimal(s.seriesMinor[i] ?? 0, currency))]),
  );
}

export function funnelCsv(steps: { label: string; value: number }[]): string {
  return tableToCsv(["Step", "Count"], steps.map((s) => [s.label, s.value]));
}

export function cohortCsv(rows: { cohort: string; size: number; cells: (number | null)[] }[]): string {
  return tableToCsv(
    ["Cohort", "Customers", ...Array.from({ length: 12 }, (_, k) => `M${k} (% retained)`)],
    rows.map((r): ExportCell[] => [r.cohort, r.size, ...Array.from({ length: 12 }, (_, k) => r.cells[k] ?? "")]),
  );
}
