// Pure, dependency-free maths + formatters for the dashboard chart kit and KpiCard.
// Money is INTEGER MINOR UNITS end to end (cents); it is only divided by the currency's minor-unit
// exponent at the moment of formatting, so sums never accumulate float drift.

export type ValueKind = "money" | "number" | "percent";

export interface FormatOptions {
  kind: ValueKind;
  currency?: string;
  locale?: string;
}

/** Minor-unit exponent of a currency (JPY = 0, USD = 2, KWD = 3), from Intl itself. */
export function currencyExponent(currency: string, locale = "en-US"): number {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** Convert a major-unit amount from the DB (numeric(.,2) read as number) to integer minor units. */
export function toMinor(major: number, currency = "USD"): number {
  if (!Number.isFinite(major)) return 0;
  return Math.round(major * 10 ** currencyExponent(currency));
}

const nfCache = new Map<string, Intl.NumberFormat>();
function nf(locale: string, o: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(o);
  let f = nfCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, o);
    } catch {
      f = new Intl.NumberFormat("en-US", { ...o, style: o.style === "currency" ? "decimal" : o.style });
    }
    nfCache.set(key, f);
  }
  return f;
}

/** Exact value (tooltips, tables, KPI): money from minor units, percent as 0-100. Never NaN/Infinity. */
export function formatValue(v: number | null | undefined, { kind, currency = "USD", locale = "en-US" }: FormatOptions): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "n/a";
  if (kind === "money") return nf(locale, { style: "currency", currency }).format(v / 10 ** currencyExponent(currency, locale));
  if (kind === "percent") return `${nf(locale, { maximumFractionDigits: 1 }).format(v)}%`;
  return nf(locale, { maximumFractionDigits: 2 }).format(v);
}

/** Compact value for axis ticks ($1.2K). Money keeps the symbol. */
export function formatCompact(v: number, { kind, currency = "USD", locale = "en-US" }: FormatOptions): string {
  if (!Number.isFinite(v)) return "";
  if (kind === "money") {
    const major = v / 10 ** currencyExponent(currency, locale);
    return nf(locale, { style: "currency", currency, notation: "compact", maximumFractionDigits: Math.abs(major) < 1000 ? 0 : 1 }).format(major);
  }
  if (kind === "percent") return `${nf(locale, { maximumFractionDigits: 0 }).format(v)}%`;
  return nf(locale, { notation: "compact", maximumFractionDigits: 1 }).format(v);
}

/**
 * "Nice" axis ticks: 1/2/2.5/5 x 10^n steps covering [min, max]. Includes 0 when `zero` is set
 * (bars, areas, counts). Returns ticks plus the domain to hand to the axis.
 */
export function niceTicks(min: number, max: number, target = 5, zero = true): { ticks: number[]; domain: [number, number] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ticks: [0, 1], domain: [0, 1] };
  let lo = zero ? Math.min(0, min) : min;
  let hi = zero ? Math.max(0, max) : max;
  if (hi === lo) hi = lo + 1;
  const raw = (hi - lo) / Math.max(1, target - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  lo = Math.floor(lo / step + 1e-9) * step;
  hi = Math.ceil(hi / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let t = lo, i = 0; t <= hi + step / 2 && i < 50; t += step, i++) ticks.push(Math.round((t / step) * 1000) / 1000 * step);
  return { ticks, domain: [ticks[0], ticks[ticks.length - 1]] };
}

/** Money ticks in minor units; once the scale reaches whole currency units, steps are whole units (no duplicate "$1" labels). */
export function niceMoneyTicks(minMinor: number, maxMinor: number, currency: string, target = 5) {
  const unit = 10 ** currencyExponent(currency);
  let r = niceTicks(minMinor / unit, maxMinor / unit, target, true);
  if (r.ticks.length > 1 && r.ticks[1] - r.ticks[0] < 1 && maxMinor / unit >= 5) {
    r = niceTicks(Math.floor(minMinor / unit), Math.ceil(maxMinor / unit), target, true);
  }
  return { ticks: r.ticks.map((t) => Math.round(t * unit)), domain: r.domain.map((t) => Math.round(t * unit)) as [number, number] };
}

export type DeltaKind = "up" | "down" | "flat" | "na";
export interface Delta {
  kind: DeltaKind;
  /** Percent change rounded to 1 dp; null when kind is "na". */
  percent: number | null;
  /** "+12.3%", "-4.0%", "0%", "n/a" (">999%" capped). */
  text: string;
}

/**
 * Period-over-period change. "n/a" (never Infinity/NaN) when the base is null, 0, negative or non-finite,
 * because a percentage against a zero/negative base has no honest meaning.
 */
export function computeDelta(current: number | null | undefined, previous: number | null | undefined): Delta {
  if (current === null || current === undefined || previous === null || previous === undefined || !Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return { kind: "na", percent: null, text: "n/a" };
  }
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  if (pct === 0) return { kind: "flat", percent: 0, text: "0%" };
  const abs = Math.abs(pct);
  const body = abs > 999 ? ">999%" : `${abs.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  return { kind: pct > 0 ? "up" : "down", percent: pct, text: abs > 999 ? body : `${pct > 0 ? "+" : "-"}${body}` };
}

/** Ratio as a percentage (0-100, 1 dp); null when the denominator is not positive. */
export function ratioPercent(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** Bucket key (YYYY-MM-DD, tenant-local calendar date) -> label. Pure calendar maths, no timezone shift. */
export function formatBucket(key: string, unit: "day" | "month", long = false, locale = "en-US"): string {
  const d = new Date(`${key.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return key;
  const o: Intl.DateTimeFormatOptions =
    unit === "month" ? { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" } : { month: "short", day: "numeric", year: long ? "numeric" : undefined, timeZone: "UTC" };
  return new Intl.DateTimeFormat(locale, o).format(d);
}

/** Min/max without spread (safe for long series). */
export function extent(values: number[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo === Infinity ? [0, 0] : [lo, hi];
}
