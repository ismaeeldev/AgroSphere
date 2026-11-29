// Module 13.4 - business-hours SLA clock. ASSUMPTIONS (stated MVP simplification): working window is Mon-Fri
// 09:00-17:00 UTC (8 h/day), no holiday calendar, no DST (UTC). A ticket raised outside the window starts its clock at
// the next window opening. Pure functions, `now` injectable.
export const BH_START = 9;
export const BH_END = 17;
const HOUR = 3_600_000;

const isBusinessDay = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6;
const at = (d: Date, h: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h);

/** Earliest instant >= `from` that lies inside a working window. */
export function alignToBusinessTime(from: Date): Date {
  let t = from.getTime();
  for (let i = 0; i < 10; i++) {
    const d = new Date(t);
    if (isBusinessDay(d)) {
      if (t < at(d, BH_START)) return new Date(at(d, BH_START));
      if (t < at(d, BH_END)) return new Date(t);
    }
    t = at(d, BH_START) + 24 * HOUR; // next day's opening
  }
  return new Date(t);
}

export function computeBusinessHoursDeadline(from: Date, hours: number): Date {
  if (!Number.isFinite(hours) || hours < 0) throw new RangeError("hours must be a non-negative number");
  let cur = alignToBusinessTime(from).getTime();
  let left = hours * HOUR;
  while (left > 0) {
    const d = new Date(cur);
    const room = at(d, BH_END) - cur;
    if (left <= room) return new Date(cur + left);
    left -= room;
    cur = alignToBusinessTime(new Date(at(d, BH_END))).getTime();
  }
  return new Date(cur);
}

/** Business milliseconds elapsed between two instants (0 if to <= from). */
export function businessMsBetween(from: Date, to: Date): number {
  let cur = alignToBusinessTime(from).getTime();
  const end = to.getTime();
  let sum = 0;
  while (cur < end) {
    const d = new Date(cur);
    const close = at(d, BH_END);
    sum += Math.min(close, end) - cur;
    cur = alignToBusinessTime(new Date(close)).getTime();
  }
  return sum;
}

export const SLA_HOURS = { normal: 24, priority: 4 } as const;

export type SlaState = "ok" | "warning" | "breached" | "none";
/** Computed (never stored): >50% of window remaining -> ok, <=50% -> warning, past deadline -> breached. Resolved/closed tickets have no live SLA. */
export function getSlaState(t: { slaBreachAt: Date | null; createdAt: Date; priority: "normal" | "priority"; status: string; firstResponseAt?: Date | null }, now: Date = new Date()): SlaState {
  if (!t.slaBreachAt || t.firstResponseAt || t.status === "resolved" || t.status === "closed") return "none";
  if (now.getTime() >= t.slaBreachAt.getTime()) return "breached";
  const windowMs = SLA_HOURS[t.priority] * HOUR;
  // Remaining business time to the CURRENT deadline (a reopened ticket gets a fresh deadline, so createdAt is not the clock start).
  const remaining = businessMsBetween(now, t.slaBreachAt);
  return remaining < windowMs / 2 ? "warning" : "ok";
}
