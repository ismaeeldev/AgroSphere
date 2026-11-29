// SRS 2.2.1b's pending-application SLA: 5 business days (weekends excluded; public holidays are
// deliberately NOT accounted for — the SRS doesn't specify that level of precision).
const OVERDUE_BUSINESS_DAYS = 5;

export function countBusinessDays(from: Date, to: Date): number {
  let count = 0;
  const cursor = new Date(from);
  // UTC methods throughout so the result doesn't depend on the server's timezone (cron runs in UTC).
  cursor.setUTCHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setUTCHours(0, 0, 0, 0);

  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

// `now` is injectable (defaults to the current time) so a batch job can evaluate every row against
// one consistent instant, and so the business-day math can be tested deterministically.
export function getPendingApplicationAge(
  tenant: { pendingSince: Date | null },
  now: Date = new Date()
): { businessDays: number; isOverdue: boolean } {
  if (!tenant.pendingSince) return { businessDays: 0, isOverdue: false };
  const businessDays = countBusinessDays(tenant.pendingSince, now);
  // SRS 2.2.1b: "A `pending` application older than 5 business days" -> strictly greater than 5.
  return { businessDays, isOverdue: businessDays > OVERDUE_BUSINESS_DAYS };
}
