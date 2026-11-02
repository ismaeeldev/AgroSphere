// Module 6.6 — client-safe Finance date-range definitions (no Prisma import), shared by the
// Finance page's range selector and lib/finance/queries.ts.
export type FinanceRange = "7d" | "30d" | "90d" | "ytd";

export const FINANCE_RANGES: { value: FinanceRange; label: string; comparison: string }[] = [
  { value: "7d", label: "7 days", comparison: "previous 7 days" },
  { value: "30d", label: "30 days", comparison: "previous 30 days" },
  { value: "90d", label: "90 days", comparison: "previous 90 days" },
  { value: "ytd", label: "This year", comparison: "same period last year" },
];

export function parseFinanceRange(v: string | null | undefined): FinanceRange {
  return v === "7d" || v === "90d" || v === "ytd" ? v : "30d";
}
