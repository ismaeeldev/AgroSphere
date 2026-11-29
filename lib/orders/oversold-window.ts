// F-201: pure rule, no imports (so it can be unit-tested without a database or environment).
// The window counts from order creation: the customer paid within the checkout session (at most 24 h), so 72 h from creation is always at
// least ~48 h after payment.
export const OVERSOLD_AUTO_REFUND_AFTER_HOURS = 72;

export function isOversoldOverdue(createdAt: Date, now: Date, afterHours: number = OVERSOLD_AUTO_REFUND_AFTER_HOURS): boolean {
  return now.getTime() - createdAt.getTime() >= afterHours * 3_600_000;
}

/** F-451: whole hours left before the automatic refund (0 when overdue). */
export function oversoldHoursLeft(createdAt: Date, now: Date, afterHours: number = OVERSOLD_AUTO_REFUND_AFTER_HOURS): number {
  return Math.max(0, Math.ceil((createdAt.getTime() + afterHours * 3_600_000 - now.getTime()) / 3_600_000));
}
