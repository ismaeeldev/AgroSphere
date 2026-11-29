// Pure date-range presets + comparison periods for the dashboard DateRangePicker.
// Ranges are inclusive local calendar days ("YYYY-MM-DD") in the TENANT timezone; instants are
// derived with zonedMidnightUtc so DST days and tenant offsets never shift a boundary.
import { localYmd, zonedMidnightUtc } from "@/lib/tz";

export type RangePresetId = "today" | "yesterday" | "7d" | "30d" | "90d" | "mtd" | "last-month" | "ytd";
export type CompareMode = "none" | "previous" | "year";
export interface DayRange { from: string; to: string }

export const RANGE_PRESETS: { id: RangePresetId; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "mtd", label: "Month to date" },
  { id: "last-month", label: "Last month" },
  { id: "ytd", label: "Year to date" },
];

const pad = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const parse = (k: string) => { const [y, m, d] = k.split("-").map(Number); return { y, m, d }; };
const toUtc = (k: string) => { const { y, m, d } = parse(k); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms: number) => { const t = new Date(ms); return key(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
export const addDays = (k: string, n: number) => fromUtc(toUtc(k) + n * 86_400_000);
export const dayCount = (r: DayRange) => Math.round((toUtc(r.to) - toUtc(r.from)) / 86_400_000) + 1;

export function isValidDayKey(k: unknown): k is string {
  if (typeof k !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return false;
  const { y, m, d } = parse(k);
  return fromUtc(Date.UTC(y, m - 1, d)) === k;
}

export function presetRange(id: RangePresetId, now: Date, tz: string): DayRange {
  const { y, m, d } = localYmd(now, tz);
  const today = key(y, m, d);
  switch (id) {
    case "today": return { from: today, to: today };
    case "yesterday": { const t = addDays(today, -1); return { from: t, to: t }; }
    case "7d": return { from: addDays(today, -6), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "90d": return { from: addDays(today, -89), to: today };
    case "mtd": return { from: key(y, m, 1), to: today };
    case "last-month": {
      const first = key(y, m, 1);
      return { from: key(parse(addDays(first, -1)).y, parse(addDays(first, -1)).m, 1), to: addDays(first, -1) };
    }
    case "ytd": return { from: key(y, 1, 1), to: today };
  }
}

/** Comparison period: "previous" = the same number of days immediately before; "year" = same dates one year earlier. */
export function comparisonRange(r: DayRange, mode: CompareMode): DayRange | null {
  if (mode === "none") return null;
  if (mode === "previous") { const n = dayCount(r); return { from: addDays(r.from, -n), to: addDays(r.from, -1) }; }
  const shift = (k: string) => { const p = parse(k); const dim = new Date(Date.UTC(p.y - 1, p.m, 0)).getUTCDate(); return key(p.y - 1, p.m, Math.min(p.d, dim)); };
  return { from: shift(r.from), to: shift(r.to) };
}

/** Half-open UTC instants [start, end) for a day range in the tenant timezone. */
export function rangeToInstants(r: DayRange, tz: string): { start: Date; end: Date } {
  const f = parse(r.from);
  const t = parse(addDays(r.to, 1));
  return { start: zonedMidnightUtc(f.y, f.m, f.d, tz), end: zonedMidnightUtc(t.y, t.m, t.d, tz) };
}

/** Reads ?from&to&compare; invalid/reversed input falls back to the default preset. */
export function parseRangeParams(sp: URLSearchParams, now: Date, tz: string, fallback: RangePresetId = "30d"): { range: DayRange; compare: CompareMode } {
  const from = sp.get("from"), to = sp.get("to");
  const c = sp.get("compare");
  const compare: CompareMode = c === "previous" || c === "year" ? c : "none";
  if (isValidDayKey(from) && isValidDayKey(to) && from <= to && dayCount({ from, to }) <= 732) return { range: { from, to }, compare };
  return { range: presetRange(fallback, now, tz), compare };
}
