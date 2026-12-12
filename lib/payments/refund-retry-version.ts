/**
 * PAY-5: Stripe replays a cached 4xx/5xx for the SAME idempotency key for 24h. The late-payment auto-refund used a fixed key, so a
 * `balance_insufficient` failure was replayed by every Inngest retry and by the hourly sweep for a whole day even after the store topped up.
 * The generation advances once per hour since the payment event, so quick retries still replay (no hammering) while later retries get a
 * fresh key. This is safe because the refund is always "full" = recomputed from the LIVE charge: if an earlier attempt secretly succeeded the
 * new attempt sees nothing left and answers already_fully_refunded instead of refunding twice.
 */
export function lateRefundKeyVersion(eventCreatedSec: number | undefined, nowMs: number = Date.now()): number {
  if (typeof eventCreatedSec !== "number" || !Number.isFinite(eventCreatedSec)) return 0;
  const hours = Math.floor((nowMs / 1000 - eventCreatedSec) / 3600);
  return Math.min(Math.max(hours, 0), 24 * 30);
}
