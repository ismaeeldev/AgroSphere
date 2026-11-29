// Module 13.1 - billing-period arithmetic. All maths is UTC and anchored on the ORIGINAL anchor's day-of-month
// (never chained from a previously clamped date), so an anchor of Jan 31 gives Feb 28/29, then Mar 31 again.

/** Adds whole calendar months in UTC, clamping the day to the target month's last day (Jan 31 + 1 -> Feb 28/29). */
export function addMonthsUtc(d: Date, months: number): Date {
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const y = Math.floor(total / 12);
  const m = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

export interface UsagePeriod {
  start: Date;
  /** Exclusive end = the next anniversary. */
  end: Date;
}

/** The monthly period containing `now`, for a tenant whose billing anniversary is `anchor`. */
export function usagePeriod(anchor: Date, now: Date): UsagePeriod {
  if (now.getTime() < anchor.getTime()) return { start: anchor, end: addMonthsUtc(anchor, 1) };
  let n = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (now.getUTCMonth() - anchor.getUTCMonth());
  let start = addMonthsUtc(anchor, n);
  if (start.getTime() > now.getTime()) {
    n -= 1;
    start = addMonthsUtc(anchor, n);
  }
  return { start, end: addMonthsUtc(anchor, n + 1) };
}

/** Whole days (ceil) until the period resets. */
export function daysUntilReset(period: UsagePeriod, now: Date): number {
  return Math.max(0, Math.ceil((period.end.getTime() - now.getTime()) / 86_400_000));
}

export const GRANDFATHER_MONTHS = 12;

/** The instant the price lock stops applying (inclusive boundary = expired at exactly 12 months). */
export function lockExpiresAt(priceLockedAt: Date): Date {
  return addMonthsUtc(priceLockedAt, GRANDFATHER_MONTHS);
}

export function isLockActive(priceLockedAt: Date | null, now: Date): boolean {
  if (!priceLockedAt) return false;
  return now.getTime() < lockExpiresAt(priceLockedAt).getTime();
}
