// Pure date-range math for the Super Admin range picker (UTC day boundaries, inclusive `to`). Unit-tested.
export type RangePreset = "7d" | "30d" | "90d" | "mtd" | "ytd";
export type CompareMode = "none" | "previous" | "year";
export interface DateRange { from: string; to: string }
export interface ResolvedRange { range: DateRange; compare: DateRange | null }

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (s: string) => new Date(`${s}T00:00:00.000Z`);

export function resolveRange(preset: RangePreset, compare: CompareMode, now: Date = new Date()): ResolvedRange {
  const today = parse(iso(now));
  let from: Date;
  if (preset === "mtd") from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  else if (preset === "ytd") from = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  else from = new Date(today.getTime() - (Number.parseInt(preset, 10) - 1) * DAY);
  const range = { from: iso(from), to: iso(today) };
  return { range, compare: compare === "none" ? null : comparisonFor(range, compare) };
}

/** "previous" = the equally long window ending the day before `from`; "year" = same dates one year earlier. */
export function comparisonFor(range: DateRange, mode: Exclude<CompareMode, "none">): DateRange {
  const from = parse(range.from);
  const to = parse(range.to);
  if (mode === "year") {
    const shift = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()));
    return { from: iso(shift(from)), to: iso(shift(to)) };
  }
  const days = Math.round((to.getTime() - from.getTime()) / DAY) + 1;
  const pTo = new Date(from.getTime() - DAY);
  return { from: iso(new Date(pTo.getTime() - (days - 1) * DAY)), to: iso(pTo) };
}

/** Percentage change current vs previous; null when the baseline is 0 (no meaningful percentage, never Infinity). */
export function pctChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
