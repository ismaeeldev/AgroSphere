import { resolveRange, type CompareMode, type DateRange, type RangePreset } from "@/components/platform/ui/date-range";
import { getRangeTotals, type RangeTotals } from "./range-totals";
import { cached } from "./cache";
import { dashboardCacheKey } from "./shared";
import { periodDelta, type Delta } from "./kpis";

// Super Admin audit C - overview comparison (previous period / same period last year). Buckets are UTC days (the platform has no single
// timezone; documented). A range that ends today is flagged partial so the UI can label it.
export const PRESETS: readonly RangePreset[] = ["7d", "30d", "90d", "mtd", "ytd"];
export const COMPARES: readonly CompareMode[] = ["none", "previous", "year"];
export const parsePreset = (v: unknown): RangePreset => ((PRESETS as readonly unknown[]).includes(v) ? (v as RangePreset) : "30d");
export const parseCompare = (v: unknown): CompareMode => ((COMPARES as readonly unknown[]).includes(v) ? (v as CompareMode) : "none");

export interface ComparisonRow { key: string; label: string; current: number; previous: number | null; delta: Delta | null; currency?: string }
export interface Comparison { range: DateRange; compare: DateRange | null; partial: boolean; rows: ComparisonRow[]; generatedAt: string }

/** Pure: assemble rows from the two windows' totals (zero/negative-base safe through periodDelta). */
export function buildComparison(cur: RangeTotals, prev: RangeTotals | null, range: DateRange, compare: DateRange | null, now: Date): Comparison {
  const rows: ComparisonRow[] = [];
  const add = (key: string, label: string, c: number, p: number | null, currency?: string) => rows.push({ key, label, current: c, previous: p, delta: p === null ? null : periodDelta(c, p), currency });
  add("signups", "Signups", cur.signups, prev ? prev.signups : null);
  add("churn", "Churned tenants", cur.churn, prev ? prev.churn : null);
  const cur$ = new Map(cur.gmv.map((g) => [g.currency, g.minor]));
  const prev$ = new Map((prev?.gmv ?? []).map((g) => [g.currency, g.minor]));
  for (const cc of [...new Set([...cur$.keys(), ...prev$.keys()])].sort()) add(`gmv:${cc}`, `GMV (${cc})`, cur$.get(cc) ?? 0, prev ? (prev$.get(cc) ?? 0) : null, cc);
  return { range, compare, partial: range.to >= now.toISOString().slice(0, 10), rows, generatedAt: now.toISOString() };
}

export async function loadComparison(preset: RangePreset, mode: CompareMode, now: Date = new Date()): Promise<Comparison> {
  const { range, compare } = resolveRange(preset, mode, now);
  const key = (r: DateRange) => dashboardCacheKey(`range:${r.from}:${r.to}`);
  const [cur, prev] = await Promise.all([
    cached(key(range), () => getRangeTotals(range.from, range.to)),
    compare ? cached(key(compare), () => getRangeTotals(compare.from, compare.to)) : Promise.resolve(null),
  ]);
  return buildComparison(cur, prev, range, compare, now);
}

export const CSV_HEAD = ["Metric", "Current", "Comparison", "Change %"] as const;
const fmt = (r: ComparisonRow, v: number) => (r.currency ? (v / 100).toFixed(2) : String(v));
/** The exact cells the on-screen table shows, as strings (the CSV export and the parity test both use this). */
export function comparisonCsvRows(c: Comparison): string[][] {
  return c.rows.map((r) => [r.label, fmt(r, r.current), r.previous === null ? "" : fmt(r, r.previous), r.delta?.pct == null ? "" : String(r.delta.pct)]);
}
