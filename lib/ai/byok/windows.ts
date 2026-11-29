// Time windows (section 2): company limits use the tenant timezone; trial/platform pools use UTC, week = Monday 00:00 UTC.
export function weekStartUtc(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - dow * 864e5);
}
export const nextWeekResetUtc = (now: Date): Date => new Date(weekStartUtc(now).getTime() + 7 * 864e5);
export const utcDayKey = (now: Date): string => now.toISOString().slice(0, 10);
export const nextUtcMidnight = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

function parts(now: Date, tz: string): { y: string; m: string; d: string } {
  const opts = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, ...opts });
  } catch {
    fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...opts });
  }
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return { y: p.year, m: p.month, d: p.day };
}
export const tzDayKey = (now: Date, tz: string): string => {
  const p = parts(now, tz);
  return `${p.y}-${p.m}-${p.d}`;
};
export const tzMonthKey = (now: Date, tz: string): string => {
  const p = parts(now, tz);
  return `${p.y}-${p.m}`;
};
/** Seconds until the tenant-local day ends (>=60), the counter TTL. Derived from the local key change, so DST-safe. */
export function secondsUntilTzDayEnds(now: Date, tz: string): number {
  const key = tzDayKey(now, tz);
  for (let s = 60; s <= 26 * 3600; s += 60) if (tzDayKey(new Date(now.getTime() + s * 1000), tz) !== key) return s;
  return 24 * 3600;
}

/** F-3001: the instant (minute precision) the tenant-local day / month began, for the ledger fallback when Redis is down. */
function windowStart(now: Date, tz: string, keyOf: (d: Date, tz: string) => string, maxHours: number): Date {
  const key = keyOf(now, tz);
  let h = 1;
  while (h <= maxHours && keyOf(new Date(now.getTime() - h * 3600_000), tz) === key) h++;
  // the boundary lies between now-h hours (other window) and now-(h-1) hours (same window): find the first minute of the current window
  const lo = new Date(now.getTime() - h * 3600_000);
  for (let m = 1; m <= 60; m++) {
    const t = new Date(lo.getTime() + m * 60_000);
    if (keyOf(t, tz) === key) return t;
  }
  return new Date(now.getTime() - (h - 1) * 3600_000);
}
export const tzDayStart = (now: Date, tz: string): Date => windowStart(now, tz, tzDayKey, 26);
export const tzMonthStart = (now: Date, tz: string): Date => windowStart(now, tz, tzMonthKey, 32 * 24);
